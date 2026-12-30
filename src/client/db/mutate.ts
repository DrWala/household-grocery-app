import { now as clockNow } from '../../shared/clock'
import { applyOp } from '../../shared/sync/merge'
import type { Op } from '../../shared/sync/types'
import type { GroceryDb } from './db'
import { emitLocalChange } from './changes'
import { enqueue } from './outbox'

import { SYNCED_TABLES as SYNCED } from '../../shared/sync/types'

/**
 * Every change a person makes goes through here: one transaction updates the local rows (so the screen
 * shows it at once) and queues the operations for the server. Either both happen or neither does.
 */
export async function mutate(db: GroceryDb, householdId: string, userId: string, ops: Op[], now: number = clockNow()): Promise<void> {
  await db.transaction('rw', [db.outbox, ...SYNCED.map((t) => db[t])], async () => {
    for (const op of ops) {
      const table = db.table(op.table)
      const next = applyOp(await table.get(op.rowId), op, { now, userId, householdId })
      await table.put(next)
    }
    await enqueue(db, householdId, ops)
  })
  emitLocalChange(householdId)
}

/** Forget one household completely: its rows, its waiting changes and its sync position. */
export async function wipeHousehold(db: GroceryDb, householdId: string): Promise<void> {
  await db.transaction('rw', [db.meta, db.outbox, ...SYNCED.map((t) => db[t])], async () => {
    for (const t of SYNCED) await db[t].where('household_id').equals(householdId).delete()
    await db.outbox.where('householdId').equals(householdId).delete()
    await db.meta.delete(`sync:${householdId}`)
    await db.meta.delete(`members:${householdId}`)
  })
}

/** Forget everything of every household and the cached login. The diagnostic event log stays. */
export async function wipeAll(db: GroceryDb): Promise<void> {
  await db.transaction('rw', [db.meta, db.outbox, ...SYNCED.map((t) => db[t])], async () => {
    await Promise.all([db.meta.clear(), db.outbox.clear(), ...SYNCED.map((t) => db[t].clear())])
  })
}
