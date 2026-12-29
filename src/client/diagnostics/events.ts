import { cleanDetails, LABEL, type Details } from '../../shared/logs'
import { now } from '../../shared/clock'
import type { GroceryDb } from '../db/db'

const KEEP = 200
const MAX_PER_SEND = 100

/** Records something that happened. Never throws, and never stores names, notes, codes or tokens. */
export async function logEvent(db: GroceryDb, level: 'info' | 'warn' | 'error', event: string, details?: unknown): Promise<void> {
  try {
    if (!LABEL.test(event)) return
    await db.transaction('rw', db.events, async () => {
      await db.events.add({ at: now(), level, event, details: cleanDetails(details) })
      const extra = (await db.events.count()) - KEEP
      if (extra > 0) await db.events.orderBy('id').limit(extra).delete()
    })
  } catch { /* logging must never get in the way */ }
}

/**
 * Sends warnings and errors that have not been sent yet (everything, plus a summary, for a report).
 * Returns false when it could not reach the server; the events stay queued for the next try.
 */
export async function sendPending(
  db: GroceryDb, fetchFn: typeof fetch, build: number, opts: { report?: Details } = {},
): Promise<boolean> {
  const unsent = (await db.events.toArray()).filter((e) => e.sent === undefined && (opts.report || e.level !== 'info')).slice(0, MAX_PER_SEND - 1)
  if (!unsent.length && !opts.report) return true
  const events = unsent.map((e) => ({ level: e.level, event: e.event, details: e.details, at: e.at }))
  if (opts.report) events.push({ level: 'info', event: 'report.sent', details: cleanDetails(opts.report), at: now() })
  try {
    const res = await fetchFn('/api/logs', {
      method: 'POST', credentials: 'same-origin',
      headers: { 'content-type': 'application/json', 'x-build': String(build) },
      body: JSON.stringify({ build, events }),
    })
    if (!res.ok) return false
    const stamp = now()
    await db.events.bulkPut(unsent.map((e) => ({ ...e, sent: stamp })))
    return true
  } catch {
    return false
  }
}
