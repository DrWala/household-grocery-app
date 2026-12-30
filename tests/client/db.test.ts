import 'fake-indexeddb/auto'
import Dexie from 'dexie'
import { beforeEach, describe, expect, it } from 'vitest'
import { GroceryDb } from '../../src/client/db/db'
import { countPending, peekBatch, removeOps } from '../../src/client/db/outbox'
import { mutate, wipeAll, wipeHousehold } from '../../src/client/db/mutate'
import type { Op } from '../../src/shared/sync/types'

let db: GroceryDb
let n = 0
beforeEach(() => { db = new GroceryDb(`test-${++n}-${Math.random()}`) })

let k = 0
const op = (table: Op['table'], rowId: string, fields: Op['fields'], ts = 1000): Op =>
  ({ id: `op-${++k}`, v: 1, table, rowId, kind: 'upsert', fields, ts })

describe('mutate', () => {
  it('writes the row and the waiting operation together, as the screen should see them at once', async () => {
    await mutate(db, 'h1', 'u1', [op('places', 'p1', { name: 'NTUC' })], 5000)
    expect(await db.places.get('p1')).toMatchObject({ id: 'p1', household_id: 'h1', name: 'NTUC', updated_by: 'u1' })
    expect(await countPending(db, 'h1')).toBe(1)
  })

  it('writes neither when something in the same change fails', async () => {
    const bad = { ...op('places', 'p2', { name: 'x' }), table: 'nope' } as unknown as Op
    await expect(mutate(db, 'h1', 'u1', [op('places', 'p1', { name: 'A' }), bad], 5000)).rejects.toThrow()
    expect(await db.places.count()).toBe(0)
    expect(await countPending(db, 'h1')).toBe(0)
  })

  it('builds on the row already there, field by field', async () => {
    await mutate(db, 'h1', 'u1', [op('places', 'p1', { name: 'NTUC', position: 'a' }, 1000)], 5000)
    await mutate(db, 'h1', 'u1', [op('places', 'p1', { name: 'FairPrice' }, 2000)], 5000)
    expect(await db.places.get('p1')).toMatchObject({ name: 'FairPrice', position: 'a' })
  })
})

describe('outbox', () => {
  it('hands back operations in the order they were made, per household', async () => {
    const a = op('places', 'p1', { name: 'A' }), b = op('places', 'p2', { name: 'B' }), c = op('places', 'p3', { name: 'C' })
    await mutate(db, 'h1', 'u1', [a], 5000)
    await mutate(db, 'h2', 'u1', [c], 5000)
    await mutate(db, 'h1', 'u1', [b], 5000)
    expect((await peekBatch(db, 'h1', 10)).map((e) => e.op.id)).toEqual([a.id, b.id])
    expect((await peekBatch(db, 'h1', 1)).map((e) => e.op.id)).toEqual([a.id])
    expect((await peekBatch(db, 'h2', 10)).map((e) => e.op.id)).toEqual([c.id])
  })

  it('forgets operations once they are removed', async () => {
    await mutate(db, 'h1', 'u1', [op('places', 'p1', { name: 'A' }), op('places', 'p2', { name: 'B' })], 5000)
    const [first] = await peekBatch(db, 'h1', 1)
    await removeOps(db, [first.seq])
    expect(await countPending(db, 'h1')).toBe(1)
  })
})

describe('upgrades', () => {
  it('keeps waiting changes and rows when the database gains a table', async () => {
    const name = `upgrade-${Math.random()}`
    const v1 = new GroceryDb(name)
    await mutate(v1, 'h1', 'u1', [op('places', 'p1', { name: 'NTUC' })], 5000)
    v1.close()

    class V2 extends GroceryDb {
      constructor() {
        super(name)
        this.version(2).stores({ extra: '++id' })
      }
    }
    const v2 = new V2()
    await v2.open()
    expect(await v2.places.get('p1')).toMatchObject({ name: 'NTUC' })
    expect(await countPending(v2, 'h1')).toBe(1)
    expect(await Dexie.exists(name)).toBe(true)
  })
})

describe('new tables', () => {
  it('opens a version 1 database with waiting changes as version 2, with the new tables available', async () => {
    const name = `v1-${Math.random()}`
    const old = new Dexie(name)
    old.version(1).stores({ meta: 'key', outbox: '++seq, householdId', places: 'id, household_id', shops: 'id, household_id', categories: 'id, household_id', items: 'id, household_id', sources: 'id, household_id', events: '++id' })
    await old.open()
    await old.table('outbox').add({ householdId: 'h1', op: op('places', 'p1', { name: 'Kept' }) })
    await old.table('places').put({ id: 'p1', household_id: 'h1', name: 'Kept' })
    old.close()
    const upgraded = new GroceryDb(name)
    await upgraded.open()
    expect(await countPending(upgraded, 'h1')).toBe(1)
    expect((await upgraded.places.get('p1'))!.name).toBe('Kept')
    expect(await upgraded.entries.count()).toBe(0)
    expect(await upgraded.ticks.count()).toBe(0)
    expect(await upgraded.category_positions.count()).toBe(0)
  })

  it('wipes the new tables with the household', async () => {
    await mutate(db, 'h1', 'u1', [op('places', 'p1', { name: 'A' }), { id: 'e-op', v: 1, table: 'entries', rowId: 'e1', kind: 'upsert', fields: { item_id: 'i', place_id: 'p1', shop_id: '', status: 'to_buy' }, ts: 1000 }], 5000)
    expect(await db.entries.count()).toBe(1)
    await wipeHousehold(db, 'h1')
    expect(await db.entries.count()).toBe(0)
  })
})

describe('wiping', () => {
  beforeEach(async () => {
    await mutate(db, 'h1', 'u1', [op('places', 'p1', { name: 'One' })], 5000)
    await mutate(db, 'h2', 'u1', [op('places', 'p2', { name: 'Two' })], 5000)
    await db.meta.put({ key: 'sync:h1', value: { rev: 3 } })
    await db.meta.put({ key: 'sync:h2', value: { rev: 4 } })
    await db.meta.put({ key: 'login', value: { userId: 'u1' } })
  })

  it('removes one household\'s rows, waiting changes and sync position, and nothing else', async () => {
    await wipeHousehold(db, 'h1')
    expect(await db.places.toArray().then((r) => r.map((x) => x.id))).toEqual(['p2'])
    expect(await countPending(db, 'h1')).toBe(0)
    expect(await countPending(db, 'h2')).toBe(1)
    expect(await db.meta.get('sync:h1')).toBeUndefined()
    expect(await db.meta.get('sync:h2')).toBeDefined()
    expect(await db.meta.get('login')).toBeDefined()
  })

  it('removes everything of every household and the cached login, but keeps the event log', async () => {
    await db.events.add({ at: 1, level: 'info', event: 'x' })
    await wipeAll(db)
    expect(await db.places.count()).toBe(0)
    expect(await db.outbox.count()).toBe(0)
    expect(await db.meta.count()).toBe(0)
    expect(await db.events.count()).toBe(1)
  })

  it('wipes the saved member names with the household, so a removed person\'s old household leaves no names behind', async () => {
    await db.meta.put({ key: 'members:h1', value: [{ id: 'u1', name: 'Sam' }] })
    await db.meta.put({ key: 'members:h2', value: [{ id: 'u1', name: 'Sam' }] })
    await wipeHousehold(db, 'h1')
    expect(await db.meta.get('members:h1')).toBeUndefined()
    expect(await db.meta.get('members:h2')).toBeDefined()
  })
})
