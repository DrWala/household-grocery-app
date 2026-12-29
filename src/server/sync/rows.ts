import { TABLE_SPECS } from '../../shared/sync/schema'
import type { Row, SyncedTable } from '../../shared/sync/types'

const COMMON = ['household_id', 'rev', 'updated_at', 'updated_by', 'deleted_at', 'ft'] as const

/** Every column of a synced table, in a fixed order. */
export const columnsOf = (table: SyncedTable): string[] => ['id', ...Object.keys(TABLE_SPECS[table].fields), ...COMMON]

/** Turns a D1 row into the shape the shared merge works on (booleans and the ft map decoded). */
export function rowFromDb(table: SyncedTable, raw: Record<string, unknown>): Row {
  const row = { ...raw } as Row
  for (const [name, f] of Object.entries(TABLE_SPECS[table].fields)) if (f.type === 'boolean') row[name] = raw[name] === 1 || raw[name] === true
  row.ft = JSON.parse((raw.ft as string) || '{}')
  return row
}

/** Values for `columnsOf(table)`, ready to bind. */
export function valuesOf(table: SyncedTable, row: Row): unknown[] {
  return columnsOf(table).map((c) => {
    if (c === 'ft') return JSON.stringify(row.ft)
    const v = row[c]
    return typeof v === 'boolean' ? (v ? 1 : 0) : v ?? null
  })
}
