export const SYNCED_TABLES = ['places', 'shops', 'categories', 'items', 'sources', 'entries', 'ticks', 'category_positions'] as const
export type SyncedTable = (typeof SYNCED_TABLES)[number]

export type FieldValue = string | number | boolean | null

/** One change. `fields` holds only the fields that changed; `ts` is the client's edit time. */
export type Op = {
  id: string
  v: 1
  table: SyncedTable
  rowId: string
  kind: 'upsert' | 'delete'
  fields: Record<string, FieldValue>
  ts: number
}

export type Row = {
  id: string
  household_id: string
  rev: number
  updated_at: number
  updated_by: string
  deleted_at: number | null
  /** Field name to the time that field was last edited. */
  ft: Record<string, number>
  [field: string]: unknown
}

export type RejectReason =
  | 'unsupported_version' | 'unknown_table' | 'unknown_field' | 'bad_type' | 'missing_field'
  | 'bad_id' | 'too_long' | 'bad_reference' | 'unknown_household'
