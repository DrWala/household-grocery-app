import { TABLE_SPECS } from './schema'
import type { Op, Row, SyncedTable } from './types'

export type { Row }

type Ctx = { now: number; userId: string; householdId: string }

function blank(table: SyncedTable, id: string, ctx: Ctx): Row {
  const row: Row = { id, household_id: ctx.householdId, rev: 0, updated_at: 0, updated_by: ctx.userId, deleted_at: null, ft: {} }
  for (const [name, f] of Object.entries(TABLE_SPECS[table].fields)) {
    row[name] = f.nullable ? null : f.type === 'boolean' ? false : f.type === 'number' ? 0 : ''
  }
  return row
}

/**
 * Applies one operation to a row (or creates it) and returns the new row. Pure: the input is never changed.
 * Each field is decided on its own: the value with the latest edit time wins, and an edit time can never be later
 * than the server's clock. Used by the server and, optimistically, by the phone, so they cannot disagree.
 */
export function applyOp(row: Row | undefined, op: Op, ctx: Ctx): Row {
  const next: Row = row ? { ...row, ft: { ...row.ft } } : blank(op.table, op.rowId, ctx)
  const at = Math.min(op.ts, ctx.now)
  let changed = false

  const set = (field: string, value: unknown) => {
    if (at >= (next.ft[field] ?? -Infinity)) {
      next[field] = value
      next.ft[field] = at
      changed = true
    }
  }

  if (op.kind === 'delete') {
    set('deleted_at', at)
  } else {
    for (const [field, value] of Object.entries(op.fields)) set(field, value)
    // Linking an item to a place again brings the source back; editing other deleted rows does not.
    if (op.table === 'sources') set('deleted_at', null)
  }

  if (changed) {
    next.updated_at = Math.max(next.updated_at, at)
    next.updated_by = ctx.userId
  }
  return next
}
