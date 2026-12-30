import Dexie, { type Table } from 'dexie'
import type { Op, Row } from '../../shared/sync/types'

export type OutboxEntry = { seq: number; householdId: string; op: Op }
export type StoredEvent = { id?: number; at: number; level: 'info' | 'warn' | 'error'; event: string; details?: Record<string, string | number | boolean>; sent?: number }

/**
 * The phone's copy of everything. The screens read only from here; changes are written here first
 * and queued in `outbox` until the server has them.
 */
export class GroceryDb extends Dexie {
  meta!: Table<{ key: string; value: unknown }, string>
  outbox!: Table<OutboxEntry, number>
  places!: Table<Row, string>
  shops!: Table<Row, string>
  categories!: Table<Row, string>
  items!: Table<Row, string>
  sources!: Table<Row, string>
  entries!: Table<Row, string>
  ticks!: Table<Row, string>
  category_positions!: Table<Row, string>
  events!: Table<StoredEvent, number>

  constructor(name = 'grocery') {
    super(name)
    this.version(1).stores({
      meta: 'key',
      outbox: '++seq, householdId',
      places: 'id, household_id',
      shops: 'id, household_id',
      categories: 'id, household_id',
      items: 'id, household_id',
      sources: 'id, household_id',
      events: '++id',
    })
    // Phase 3: shopping entries, ticks and category order. Existing tables and waiting changes are kept.
    this.version(2).stores({
      entries: 'id, household_id',
      ticks: 'id, household_id',
      category_positions: 'id, household_id',
    })
  }
}
