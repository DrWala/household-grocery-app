import type { FieldValue, Op, RejectReason, SyncedTable } from './types'
import { SYNCED_TABLES } from './types'

type FieldSpec = { type: 'string' | 'number' | 'boolean'; nullable?: boolean; max?: number }
type TableSpec = {
  fields: Record<string, FieldSpec>
  /** Fields that must name a live row of another table in the same household. */
  refs: Record<string, SyncedTable>
  /** Fields a brand-new row must be created with. */
  required: string[]
}

const NAME = { type: 'string', max: 120 } as const
const NOTE = { type: 'string', max: 500 } as const
const POS = { type: 'string', max: 64 } as const
const TIME = { type: 'number', nullable: true } as const

export const TABLE_SPECS: Record<SyncedTable, TableSpec> = {
  places: { fields: { name: NAME, position: POS, show_at_home: { type: 'boolean' }, hidden_at: TIME }, refs: {}, required: ['name'] },
  shops: { fields: { place_id: { type: 'string', max: 64 }, name: NAME, note: NOTE, position: POS, hidden_at: TIME }, refs: { place_id: 'places' }, required: ['place_id', 'name'] },
  categories: { fields: { name: NAME }, refs: {}, required: ['name'] },
  items: {
    fields: { name: NAME, category_id: { type: 'string', nullable: true, max: 64 }, note: NOTE, at_home: NAME, at_home_updated_at: TIME, hidden_at: TIME },
    refs: { category_id: 'categories' },
    required: ['name'],
  },
  sources: {
    fields: { item_id: { type: 'string', max: 64 }, place_id: { type: 'string', max: 64 }, shop_id: { type: 'string', max: 64 }, position: POS },
    refs: { item_id: 'items', place_id: 'places', shop_id: 'shops' },
    required: ['item_id', 'place_id', 'shop_id'],
  },
}

/** Same keys always give the same id, so two phones linking the same thing offline make one row. */
export const sourceId = (itemId: string, placeId: string, shopId: string | null): string =>
  `${itemId}|${placeId}|${shopId || 'none'}`

const ID = /^[A-Za-z0-9_.:|-]{1,200}$/
const isObject = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x)

export function validateOp(raw: unknown): { ok: true; op: Op } | { ok: false; reason: RejectReason } {
  const no = (reason: RejectReason) => ({ ok: false, reason }) as const
  if (!isObject(raw)) return no('bad_id')
  if (raw.v !== 1) return no('unsupported_version')
  if (typeof raw.id !== 'string' || !ID.test(raw.id) || typeof raw.rowId !== 'string' || !ID.test(raw.rowId)) return no('bad_id')
  if (!(SYNCED_TABLES as readonly string[]).includes(raw.table as string)) return no('unknown_table')
  if (raw.kind !== 'upsert' && raw.kind !== 'delete') return no('bad_type')
  if (typeof raw.ts !== 'number' || !Number.isFinite(raw.ts)) return no('bad_type')
  if (!isObject(raw.fields)) return no('bad_type')

  const table = raw.table as SyncedTable
  const spec = TABLE_SPECS[table]
  for (const [name, value] of Object.entries(raw.fields)) {
    const f = spec.fields[name]
    if (!f) return no('unknown_field')
    if (value === null) { if (!f.nullable) return no('bad_type'); continue }
    if (typeof value !== f.type) return no('bad_type')
    if (f.type === 'number' && !Number.isFinite(value as number)) return no('bad_type')
    if (f.type === 'string' && (value as string).length > (f.max ?? 120)) return no('too_long')
  }

  if (table === 'sources') {
    const f = raw.fields as Record<string, FieldValue>
    if (raw.kind === 'upsert') {
      for (const k of ['item_id', 'place_id', 'shop_id']) if (!(k in f)) return no('missing_field')
      if (raw.rowId !== sourceId(f.item_id as string, f.place_id as string, f.shop_id as string)) return no('bad_id')
    }
  }
  return { ok: true, op: raw as unknown as Op }
}
