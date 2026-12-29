import { Hono } from 'hono'
import { logQuietly } from '../../server/logs'
import { applyOps, SyncBusy } from '../../server/sync/apply'
import { autoClear } from '../../server/sync/autoclear'
import { getMinimumBuild } from '../../server/sync/config'
import { changesSince } from '../../server/sync/pull'
import { MAX_OPS_PER_SYNC, type SyncRequest, type SyncResponse } from '../../shared/sync/protocol'
import { type AppEnv, requireAuth } from '../middleware'

export const sync = new Hono<AppEnv>()

const isCount = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x) && x >= 0

sync.post('/api/sync', requireAuth, async (c) => {
  let req: Partial<SyncRequest>
  try { req = await c.req.json() } catch { return c.json({ error: 'bad_request' }, 400) }
  if (typeof req.householdId !== 'string' || !isCount(req.since) || typeof req.syncVersion !== 'string' || !Array.isArray(req.ops) || !isCount(req.build)) {
    return c.json({ error: 'bad_request' }, 400)
  }
  const { householdId, since, syncVersion, ops, build } = req as SyncRequest

  const member = await c.env.DB.prepare('SELECT 1 AS ok FROM memberships WHERE household_id = ? AND user_id = ?').bind(householdId, c.var.userId).first()
  if (!member) return c.json({ error: 'forbidden' }, 403)
  if (ops.length > MAX_OPS_PER_SYNC) return c.json({ error: 'too_many_operations', max: MAX_OPS_PER_SYNC }, 413)

  const db = c.env.DB
  await db.prepare('UPDATE sessions SET build_number = ? WHERE id = ? AND build_number != ?').bind(build, c.var.sessionId, build).run()

  const household = (await db.prepare('SELECT rev, sync_version FROM households WHERE id = ?').bind(householdId).first<{ rev: number; sync_version: string }>())!
  const minimumBuild = await getMinimumBuild(db)
  const blocked = build < minimumBuild

  let applied: string[] = [], rejected: SyncResponse['rejected'] = [], rev = household.rev
  if (ops.length) {
    try {
      const result = await applyOps(db, { householdId, userId: c.var.userId, ops, now: c.var.now })
      ;({ applied, rejected } = result)
      if (rejected.length) {
        const reasons = [...new Set(rejected.map((r) => r.reason))].join(',')
        await logQuietly(db, { userId: c.var.userId, sessionId: c.var.sessionId, build, now: c.var.now, events: [{ level: 'warn', event: 'sync.rejected', details: { count: rejected.length, reasons }, at: c.var.now }] })
      }
      if (result.changed) rev = (await db.prepare('SELECT rev FROM households WHERE id = ?').bind(householdId).first<{ rev: number }>())!.rev
    } catch (e) {
      if (e instanceof SyncBusy) return c.json({ error: 'busy' }, 503)
      throw e
    }
  }

  // Entries ticked more than 7 days ago are cleared as part of syncing (spec 6.1.8); a failure here never fails the sync.
  if (!blocked) {
    try { if ((await autoClear(db, householdId, c.var.now)).cleared > 0) rev = (await db.prepare('SELECT rev FROM households WHERE id = ?').bind(householdId).first<{ rev: number }>())!.rev } catch { /* try again next sync */ }
  }

  const full = !blocked && (syncVersion !== household.sync_version || since > rev)
  const rows = blocked || (!full && since === rev) ? {} : await changesSince(db, householdId, full ? 0 : since)

  const body: SyncResponse = { rev, syncVersion: household.sync_version, full, rows, applied, rejected, minimumBuild, blocked, serverTime: c.var.now }
  return c.json(body)
})
