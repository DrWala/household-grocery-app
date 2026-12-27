import { newId } from '../shared/ids'

export type ClientEvent = {
  level: 'info' | 'warn' | 'error'
  event: string
  details?: Record<string, string | number | boolean>
  at: number
}

export const MAX_EVENTS_PER_REQUEST = 100
export const MAX_EVENTS_PER_SESSION_PER_DAY = 200
const DAY = 24 * 60 * 60 * 1000
const RETENTION = 30 * DAY
const LABEL = /^[a-z0-9_.:-]{1,60}$/
const LEVELS = ['info', 'warn', 'error']
const INVITE_SHAPE = /[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{3}/
const TOKEN_SHAPE = /^[A-Za-z0-9_\-+/=]{32,}$/

/** Keeps only plain labels and short values; anything that looks like a code or token is dropped. */
export function cleanDetails(details: unknown): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = {}
  if (typeof details !== 'object' || details === null || Array.isArray(details)) return out
  for (const [k, v] of Object.entries(details)) {
    if (!LABEL.test(k)) continue
    if (typeof v === 'number' && Number.isFinite(v)) out[k] = v
    else if (typeof v === 'boolean') out[k] = v
    else if (typeof v === 'string') {
      const s = v.slice(0, 200)
      if (INVITE_SHAPE.test(s) || TOKEN_SHAPE.test(s)) continue
      out[k] = s
    }
  }
  return out
}

/**
 * Stores events a device (or the server itself) reports. Never stores names, notes, codes or tokens.
 * A device may store 200 events per day; extra ones are dropped. Each call also removes a few old rows.
 */
export async function recordLogs(
  db: D1Database,
  args: { userId: string | null; sessionId: string | null; build: number | null; events: unknown[]; now: number },
): Promise<{ stored: number }> {
  const { userId, sessionId, build, now } = args
  const clean = args.events.slice(0, MAX_EVENTS_PER_REQUEST).flatMap((raw) => {
    const e = raw as Partial<ClientEvent> | null
    if (!e || typeof e !== 'object' || !LEVELS.includes(e.level as string) || typeof e.event !== 'string' || !LABEL.test(e.event)) return []
    return [{ level: e.level as string, event: e.event, details: cleanDetails(e.details) }]
  })

  let room = clean.length
  if (sessionId) {
    const used = (await db.prepare('SELECT COUNT(*) AS c FROM logs WHERE session_id = ? AND created_at > ?').bind(sessionId, now - DAY).first<{ c: number }>())!.c
    room = Math.max(0, Math.min(clean.length, MAX_EVENTS_PER_SESSION_PER_DAY - used))
  }

  const statements = clean.slice(0, room).map((e) =>
    db.prepare('INSERT INTO logs (id, user_id, session_id, build_number, level, event, details, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(newId(), userId, sessionId, build, e.level, e.event, JSON.stringify(e.details), now))
  statements.push(db.prepare('DELETE FROM logs WHERE id IN (SELECT id FROM logs WHERE created_at < ? LIMIT 20)').bind(now - RETENTION))
  await db.batch(statements)
  return { stored: room }
}

/** For the server's own events: logging must never make a request fail. */
export async function logQuietly(db: D1Database, args: Parameters<typeof recordLogs>[1]): Promise<void> {
  try { await recordLogs(db, args) } catch { /* ignore */ }
}
