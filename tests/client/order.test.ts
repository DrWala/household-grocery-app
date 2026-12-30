import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { moveCategory, moveEntry, moveShop, planMove, positionBetween } from '../../src/client/data/order'
import { addCategory, addPlace, addShop } from '../../src/client/data/places'
import { addItem } from '../../src/client/data/items'
import { addEntry, removeEntry } from '../../src/client/data/entries'
import { loadPlaceList } from '../../src/client/data/placeList'
import { GroceryDb } from '../../src/client/db/db'
import { applyOp } from '../../src/shared/sync/merge'
import { peekBatch } from '../../src/client/db/outbox'
import { categoryPositionId, validateOp } from '../../src/shared/sync/schema'
import type { Row } from '../../src/shared/sync/types'

let db: GroceryDb
let n = 0
beforeEach(() => { db = new GroceryDb(`order-${++n}-${Math.random()}`) })
const ctx = (userId = 'u1') => ({ db, householdId: 'h1', userId })

describe('positionBetween', () => {
  it('returns a key strictly between two others, at the start and at the end', () => {
    const cases: Array<[string | undefined, string | undefined]> = [[undefined, 'a'], ['a', 'b'], ['a', 'c'], ['a', undefined], [undefined, undefined], ['az', 'b'], ['a', 'a1'], ['0a', '0b']]
    for (const [a, b] of cases) {
      const k = positionBetween(a, b)
      if (a !== undefined) expect(k.localeCompare(a, 'en'), `${a}<${k}`).toBeGreaterThan(0)
      if (b !== undefined) expect(k.localeCompare(b, 'en'), `${k}<${b}`).toBeLessThan(0)
    }
  })

  it('keeps finding room when inserting at the same spot many times', () => {
    let hi = 'b'
    for (let i = 0; i < 200; i++) {
      const k = positionBetween('a', hi)
      expect(k < hi && k > 'a').toBe(true)
      hi = k
    }
  })
})

describe('planMove', () => {
  const rows = (...ps: Array<string | undefined>) => ps.map((position, i) => ({ id: `r${i}`, position }))

  it('moves one row and changes only that row when there is room', () => {
    const out = planMove(rows('a', 'b', 'c'), 'r2', 0)
    expect(out.map((r) => r.id)).toEqual(['r2'])
    expect(out[0].position < 'a').toBe(true)
  })

  it('moves down and up by one', () => {
    expect(planMove(rows('a', 'b', 'c'), 'r0', 'down').map((r) => r.id)).toEqual(['r0'])
    expect(planMove(rows('a', 'b', 'c'), 'r0', 'up')).toEqual([])
    expect(planMove(rows('a', 'b', 'c'), 'r2', 'down')).toEqual([])
  })

  it('gives rows that have no position a place first, below those that do', () => {
    const out = planMove(rows('a', undefined, undefined), 'r2', 'up')
    const final = [...rows('a', undefined, undefined)].map((r) => ({ ...r, position: out.find((o) => o.id === r.id)?.position ?? r.position }))
    expect(final.every((r) => r.position)).toBe(true)
    expect(final.map((r) => r.id).sort((x, y) => String(final.find((f) => f.id === x)!.position).localeCompare(String(final.find((f) => f.id === y)!.position), 'en'))).toEqual(['r0', 'r2', 'r1'])
  })

  it('moves correctly when several rows share the same key (data from before keys were distinct, or two phones adding at once)', () => {
    const tied = ['A', 'B', 'C', 'D', 'E'].map((id) => ({ id, position: 'a' }))
    const apply = (changes: Array<{ id: string; position: string }>) => tied.map((r) => ({ ...r, position: changes.find((c) => c.id === r.id)?.position ?? r.position }))
    const shown = (rows: Array<{ id: string; position: string }>) => [...rows].sort((x, y) => x.position.localeCompare(y.position, 'en') || x.id.localeCompare(y.id)).map((r) => r.id)
    expect(shown(apply(planMove(tied, 'C', 'up')))).toEqual(['A', 'C', 'B', 'D', 'E'])
    expect(shown(apply(planMove(tied, 'E', 'up')))).toEqual(['A', 'B', 'C', 'E', 'D'])
    expect(shown(apply(planMove(tied, 'A', 'down')))).toEqual(['B', 'A', 'C', 'D', 'E'])
  })

  it('re-spaces the whole list instead of growing a key past 40 characters', () => {
    let list = rows('a', 'b', 'c', 'd')
    for (let i = 0; i < 400; i++) {
      // always drop the last row between the first two
      const changes = planMove(list, list[list.length - 1].id, 1)
      list = list.map((r) => ({ ...r, position: changes.find((c) => c.id === r.id)?.position ?? r.position }))
      list = [...list].sort((x, y) => String(x.position).localeCompare(String(y.position), 'en'))
    }
    expect(Math.max(...list.map((r) => String(r.position).length))).toBeLessThanOrEqual(40)
  })
})

async function listWithThree() {
  const place = await addPlace(ctx(), 'NTUC')
  const ids: string[] = []
  const entries: string[] = []
  for (const name of ['Apples', 'Bread', 'Cheese']) {
    const item = await addItem(ctx(), { name, categoryId: null, note: '', sources: [{ placeId: place, shopId: null }] })
    ids.push(item)
    entries.push(await addEntry(ctx(), { itemId: item, placeId: place, shopId: null, quantity: '' }))
  }
  return { place, ids, entries }
}
const order = async (place: string) => (await loadPlaceList(db, 'h1', place, new Map())).toBuy.flatMap((s) => s.categories.flatMap((c) => c.entries.map((e) => e.item.name)))

describe('moving entries', () => {
  it('starts in the order things were added (new items go at the bottom)', async () => {
    const { place } = await listWithThree()
    expect(await order(place)).toEqual(['Apples', 'Bread', 'Cheese'])
  })

  it('Move down and Move up swap what is shown, by changing one row each', async () => {
    const { place, ids } = await listWithThree()
    const before = (await peekBatch(db, 'h1', 100)).length
    await moveEntry(ctx(), place, null, ids[0], ids, 'down')
    expect(await order(place)).toEqual(['Bread', 'Apples', 'Cheese'])
    expect((await peekBatch(db, 'h1', 100)).length).toBe(before + 1)
    await moveEntry(ctx(), place, null, ids[0], ['b', ids[0], ids[2]].slice(1).length ? [ids[1], ids[0], ids[2]] : ids, 'up')
    expect(await order(place)).toEqual(['Apples', 'Bread', 'Cheese'])
  })

  it('moves to a given place in the list', async () => {
    const { place, ids } = await listWithThree()
    await moveEntry(ctx(), place, null, ids[2], ids, 0)
    expect(await order(place)).toEqual(['Cheese', 'Apples', 'Bread'])
  })

  it('an item comes back to its old position when removed and added again', async () => {
    const { place, ids, entries } = await listWithThree()
    await moveEntry(ctx(), place, null, ids[2], ids, 0) // Cheese, Apples, Bread
    await removeEntry(ctx(), entries[2])
    expect(await order(place)).toEqual(['Apples', 'Bread'])
    await addEntry(ctx(), { itemId: ids[2], placeId: place, shopId: null, quantity: '' })
    expect(await order(place)).toEqual(['Cheese', 'Apples', 'Bread'])
  })

  it('two phones moving different things keep both moves, whichever arrives first', async () => {
    const { place, ids } = await listWithThree()
    // Start both phones from the same rows.
    const rowsBefore = await db.sources.toArray()
    const a = new GroceryDb(`order-a-${Math.random()}`); const b = new GroceryDb(`order-b-${Math.random()}`)
    await a.sources.bulkPut(rowsBefore); await b.sources.bulkPut(rowsBefore)
    for (const d of [a, b]) { await d.items.bulkPut(await db.items.toArray()); await d.places.bulkPut(await db.places.toArray()); await d.entries.bulkPut(await db.entries.toArray()) }
    await moveEntry({ db: a, householdId: 'h1', userId: 'u1' }, place, null, ids[2], ids, 0) // phone A: Cheese to the top
    await moveEntry({ db: b, householdId: 'h1', userId: 'u2' }, place, null, ids[0], ids, 'down') // phone B: Apples below Bread
    const opsA = (await peekBatch(a, 'h1', 100)).map((e) => e.op).filter((o) => o.table === 'sources')
    const opsB = (await peekBatch(b, 'h1', 100)).map((e) => e.op).filter((o) => o.table === 'sources')
    for (const [first, second] of [[opsA, opsB], [opsB, opsA]]) {
      const merged = new Map<string, Row>(rowsBefore.map((r) => [r.id, r]))
      for (const op of [...first, ...second]) merged.set(op.rowId, applyOp(merged.get(op.rowId), op, { now: Date.now() + 10_000, userId: 'x', householdId: 'h1' }))
      const final = ids.map((id) => ({ id, p: String([...merged.values()].find((r) => r.item_id === id)!.position) })).sort((x, y) => x.p.localeCompare(y.p, 'en')).map((x) => x.id)
      // Cheese is above Apples (A's move) and Apples is below Bread (B's move).
      expect(final.indexOf(ids[2])).toBeLessThan(final.indexOf(ids[0]))
      expect(final.indexOf(ids[1])).toBeLessThan(final.indexOf(ids[0]))
    }
  })
})

describe('moving categories and shops', () => {
  it('moves a category within a shop group and remembers it in category_positions', async () => {
    const place = await addPlace(ctx(), 'NTUC')
    const dairy = await addCategory(ctx(), 'Dairy'); const veg = await addCategory(ctx(), 'Veg'); const snacks = await addCategory(ctx(), 'Snacks')
    for (const [name, cat] of [['Milk', dairy], ['Kale', veg], ['Chips', snacks]] as const) {
      const item = await addItem(ctx(), { name, categoryId: cat, note: '', sources: [{ placeId: place, shopId: null }] })
      await addEntry(ctx(), { itemId: item, placeId: place, shopId: null, quantity: '' })
    }
    const names = async () => (await loadPlaceList(db, 'h1', place, new Map())).toBuy[0].categories.map((c) => c.name)
    expect(await names()).toEqual(['Dairy', 'Snacks', 'Veg']) // alphabetical until someone orders them
    await moveCategory(ctx(), place, null, veg, [dairy, snacks, veg], 'up')
    expect(await names()).toEqual(['Dairy', 'Veg', 'Snacks'])
    expect(await db.category_positions.get(categoryPositionId(place, null, veg))).toBeDefined()
    await moveCategory(ctx(), place, null, veg, [dairy, veg, snacks], 0)
    expect(await names()).toEqual(['Veg', 'Dairy', 'Snacks'])
  })

  it('moves a shop within a place', async () => {
    const place = await addPlace(ctx(), 'Malaysia')
    const giant = await addShop(ctx(), place, 'Giant', ''); const watsons = await addShop(ctx(), place, 'Watsons', '')
    const soap = await addItem(ctx(), { name: 'Soap', categoryId: null, note: '', sources: [{ placeId: place, shopId: watsons }] })
    const comb = await addItem(ctx(), { name: 'Comb', categoryId: null, note: '', sources: [{ placeId: place, shopId: giant }] })
    await addEntry(ctx(), { itemId: soap, placeId: place, shopId: watsons, quantity: '' })
    await addEntry(ctx(), { itemId: comb, placeId: place, shopId: giant, quantity: '' })
    const shops = async () => (await loadPlaceList(db, 'h1', place, new Map())).toBuy.map((s) => s.shopName)
    expect(await shops()).toEqual(['Giant', 'Watsons'])
    await moveShop(ctx(), place, watsons, [giant, watsons], 'up')
    expect(await shops()).toEqual(['Watsons', 'Giant'])
  })
})

describe('what a move sends to the server', () => {
  it('passes the server\'s own validation for entries, categories and shops (a bare position change would be refused)', async () => {
    const place = await addPlace(ctx(), 'Malaysia')
    const giant = await addShop(ctx(), place, 'Giant', ''); const watsons = await addShop(ctx(), place, 'Watsons', '')
    const dairy = await addCategory(ctx(), 'Dairy'); const veg = await addCategory(ctx(), 'Veg')
    const ids: string[] = []
    for (const [name, cat] of [['Milk', dairy], ['Cheese', dairy], ['Kale', veg]] as const) {
      const item = await addItem(ctx(), { name, categoryId: cat, note: '', sources: [{ placeId: place, shopId: giant }] })
      ids.push(item); await addEntry(ctx(), { itemId: item, placeId: place, shopId: giant, quantity: '' })
    }
    const before = (await peekBatch(db, 'h1', 1000)).length
    await moveEntry(ctx(), place, giant, ids[0], [ids[0], ids[1]], 'down')
    await moveCategory(ctx(), place, giant, veg, [dairy, veg], 'up')
    await moveShop(ctx(), place, watsons, [giant, watsons], 'up')
    const sent = (await peekBatch(db, 'h1', 1000)).slice(before).map((e) => e.op)
    expect(new Set(sent.map((o) => o.table))).toEqual(new Set(['sources', 'category_positions', 'shops']))
    for (const op of sent) expect(validateOp(op), `${op.table} ${JSON.stringify(op.fields)}`).toEqual({ ok: true, op })
  })
})
