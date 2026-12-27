import { now } from '../../shared/clock'
import { newId } from '../../shared/ids'
import type { FieldValue, Op, SyncedTable } from '../../shared/sync/types'
import type { GroceryDb } from '../db/db'

/** Who is changing what: the phone's database, the household being edited and the person. */
export type DataCtx = { db: GroceryDb; householdId: string; userId: string }

/** A message meant for the person, such as "Please type a name." */
export class ValidationError extends Error {}

export const upsert = (table: SyncedTable, rowId: string, fields: Record<string, FieldValue>): Op =>
  ({ id: newId(), v: 1, table, rowId, kind: 'upsert', fields, ts: now() })

export const remove = (table: SyncedTable, rowId: string): Op =>
  ({ id: newId(), v: 1, table, rowId, kind: 'delete', fields: {}, ts: now() })

export function cleanName(raw: string, what = 'name'): string {
  const name = raw.trim()
  if (!name) throw new ValidationError(`Please type a ${what}.`)
  if (name.length > 120) throw new ValidationError(`That ${what} is too long (120 characters at most).`)
  return name
}
