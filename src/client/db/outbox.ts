import type { Op } from '../../shared/sync/types'
import type { GroceryDb, OutboxEntry } from './db'

/** Appends operations; call inside the same transaction that writes the rows. */
export async function enqueue(db: GroceryDb, householdId: string, ops: Op[]): Promise<void> {
  await db.outbox.bulkAdd(ops.map((op) => ({ householdId, op }) as OutboxEntry))
}

/** The oldest `n` waiting operations of a household, in the order they were made. */
export async function peekBatch(db: GroceryDb, householdId: string, n: number): Promise<OutboxEntry[]> {
  const all = await db.outbox.where('householdId').equals(householdId).toArray()
  return all.sort((a, b) => a.seq - b.seq).slice(0, n)
}

export const removeOps = (db: GroceryDb, seqs: number[]) => db.outbox.bulkDelete(seqs)

export const countPending = (db: GroceryDb, householdId: string) => db.outbox.where('householdId').equals(householdId).count()
