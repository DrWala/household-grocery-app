import type { Row, SyncedTable } from '../../shared/sync/types'
import { SYNCED_TABLES } from '../../shared/sync/types'
import { rowFromDb } from './rows'

/**
 * Every row of the household changed after `since`, oldest change first. Deleted rows are included
 * so other phones learn of the deletion. Each query uses the (household_id, rev) index.
 */
export async function changesSince(db: D1Database, householdId: string, since: number): Promise<Partial<Record<SyncedTable, Row[]>>> {
  const out: Partial<Record<SyncedTable, Row[]>> = {}
  await Promise.all(SYNCED_TABLES.map(async (table) => {
    const { results } = await db.prepare(`SELECT * FROM ${table} WHERE household_id = ? AND rev > ? ORDER BY rev`)
      .bind(householdId, since).all<Record<string, unknown>>()
    if (results.length) out[table] = results.map((r) => rowFromDb(table, r))
  }))
  return out
}
