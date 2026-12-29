import { newId } from '../../shared/ids'
import { applyOp } from '../../shared/sync/merge'
import type { Row } from '../../shared/sync/types'
import { BATCH_GUARD, guardedUpsert } from './apply'
import { rowFromDb } from './rows'

const DAY = 24 * 60 * 60 * 1000
const HOUR = 60 * 60 * 1000
const MAX_PER_RUN = 100

/**
 * Clears entries that have sat in the basket for more than 7 days (spec 3.5.6). Runs during sync, at most once an hour
 * per household, with the same revision guard as normal changes. Nothing is scheduled; a household nobody opens
 * simply catches up the next time someone does.
 */
export async function autoClear(db: D1Database, householdId: string, now: number): Promise<{ cleared: number }> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const h = await db.prepare('SELECT rev, last_autoclear_at FROM households WHERE id = ?').bind(householdId).first<{ rev: number; last_autoclear_at: number | null }>()
    if (!h || (h.last_autoclear_at !== null && now - h.last_autoclear_at < HOUR)) return { cleared: 0 }

    const { results: entries } = await db.prepare("SELECT * FROM entries WHERE household_id = ? AND status = 'in_basket' AND deleted_at IS NULL").bind(householdId).all<Record<string, unknown>>()
    const { results: ticks } = await db.prepare('SELECT entry_id, MAX(ticked_at) AS t FROM ticks WHERE household_id = ? AND unticked_at IS NULL AND deleted_at IS NULL GROUP BY entry_id')
      .bind(householdId).all<{ entry_id: string; t: number }>()
    const ticked = new Map(ticks.map((t) => [t.entry_id, t.t]))
    const expired = entries.filter((e) => ticked.has(e.id as string) && ticked.get(e.id as string)! < now - 7 * DAY).slice(0, MAX_PER_RUN)

    if (!expired.length) {
      await db.prepare('UPDATE households SET last_autoclear_at = ? WHERE id = ?').bind(now, householdId).run()
      return { cleared: 0 }
    }

    const newRev = h.rev + 1
    const batchId = newId()
    const ctx = { now, userId: 'system', householdId }
    const statements = [db.prepare('UPDATE households SET rev = ?, batch_id = ?, last_autoclear_at = ? WHERE id = ? AND rev = ?').bind(newRev, batchId, now, householdId, h.rev)]
    for (const raw of expired) {
      const row: Row = applyOp(rowFromDb('entries', raw), {
        id: `autoclear-${raw.id as string}`, v: 1, table: 'entries', rowId: raw.id as string, kind: 'upsert', ts: now,
        fields: { status: 'cleared', cleared_at: now, cleared_by: '', clear_reason: 'auto' },
      }, ctx)
      statements.push(guardedUpsert(db, 'entries', { ...row, rev: newRev }, BATCH_GUARD, [householdId, batchId]))
    }
    const results = await db.batch(statements)
    if (results[0].meta.changes === 1) return { cleared: expired.length }
  }
  return { cleared: 0 } // someone else was changing the household; the next sync tries again
}
