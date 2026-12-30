import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { restoreEntry, addEntry, editEntry, findOpenEntry, finishShopping, hideItemAndRemoveEntries, moveToList, putBack, removeEntry, setBoughtNote, tick, untick } from '../../src/client/data/entries'
import { addItem, hideItem } from '../../src/client/data/items'
import { addPlace, addShop, hidePlace, hideShop } from '../../src/client/data/places'
import { GroceryDb } from '../../src/client/db/db'
import { peekBatch } from '../../src/client/db/outbox'
import { sourceId, validateOp } from '../../src/shared/sync/schema'

let db: GroceryDb
let n = 0
beforeEach(() => { db = new GroceryDb(`entries-${++n}-${Math.random()}`) })
const ctx = (userId = 'u1', householdId = 'h1') => ({ db, householdId, userId })
const entries = async () => (await db.entries.toArray()).filter((e) => e.deleted_at === null)
const byStatus = async (s: string) => (await entries()).filter((e) => e.status === s)

async function setup() {
  const place = await addPlace(ctx(), 'NTUC')
  const other = await addPlace(ctx(), 'Malaysia')
  const milk = await addItem(ctx(), { name: 'Milk powder', categoryId: null, note: '', sources: [{ placeId: place, shopId: null }, { placeId: other, shopId: null }] })
  return { place, other, milk }
}

describe('addEntry', () => {
  it('queues the entry with its fields and links the source if it was missing, in one transaction', async () => {
    const place = await addPlace(ctx(), 'NTUC')
    const milk = await addItem(ctx(), { name: 'Milk powder', categoryId: null, note: '', sources: [] })
    const before = (await peekBatch(db, 'h1', 100)).length
    const id = await addEntry(ctx(), { itemId: milk, placeId: place, shopId: null, quantity: '2 packs', note: 'only if cheap' })
    const added = (await peekBatch(db, 'h1', 100)).slice(before).map((e) => e.op.table)
    expect(added).toEqual(['sources', 'entries'])
    expect(await db.entries.get(id)).toMatchObject({ item_id: milk, place_id: place, shop_id: '', quantity: '2 packs', note: 'only if cheap', status: 'to_buy', added_by: 'u1', cleared_by: '', clear_reason: '' })
    expect(await db.sources.get(sourceId(milk, place, null))).toBeDefined()
  })

  it('does not add a second source when the link is already there', async () => {
    const { place, milk } = await setup()
    const before = await db.sources.count()
    await addEntry(ctx(), { itemId: milk, placeId: place, shopId: null, quantity: '' })
    expect(await db.sources.count()).toBe(before)
  })

  it('allows a blank quantity', async () => {
    const { place, milk } = await setup()
    const id = await addEntry(ctx(), { itemId: milk, placeId: place, shopId: null, quantity: '' })
    expect((await db.entries.get(id))!.quantity).toBe('')
  })

  it('refuses a hidden item, a hidden place and a place that is not there, changing nothing', async () => {
    const { place, other, milk } = await setup()
    const before = (await peekBatch(db, 'h1', 100)).length
    await hideItem(ctx(), milk)
    await expect(addEntry(ctx(), { itemId: milk, placeId: place, shopId: null, quantity: '' })).rejects.toThrow(/item/i)
    await hidePlace(ctx(), other)
    const veg = await addItem(ctx(), { name: 'Rice', categoryId: null, note: '', sources: [] })
    await expect(addEntry(ctx(), { itemId: veg, placeId: other, shopId: null, quantity: '' })).rejects.toThrow(/place/i)
    await expect(addEntry(ctx(), { itemId: veg, placeId: 'nope', shopId: null, quantity: '' })).rejects.toThrow(/place/i)
    expect(await db.entries.count()).toBe(0)
    expect((await peekBatch(db, 'h1', 100)).length).toBe(before + 3) // the two hides and the new item, nothing else
  })

  it('links to a shop of the place', async () => {
    const { other, milk } = await setup()
    const shop = await addShop(ctx(), other, 'Giant', '')
    const id = await addEntry(ctx(), { itemId: milk, placeId: other, shopId: shop, quantity: '1' })
    expect((await db.entries.get(id))!.shop_id).toBe(shop)
    expect(await db.sources.get(sourceId(milk, other, shop))).toBeDefined()
  })
})

describe('findOpenEntry', () => {
  it('finds an entry still to buy on that list, but not one in the basket or on another list', async () => {
    const { place, other, milk } = await setup()
    const id = await addEntry(ctx(), { itemId: milk, placeId: place, shopId: null, quantity: '1' })
    expect((await findOpenEntry(ctx(), milk, place))!.id).toBe(id)
    expect(await findOpenEntry(ctx(), milk, other)).toBeUndefined()
    await tick(ctx(), id)
    expect(await findOpenEntry(ctx(), milk, place)).toBeUndefined()
  })
})

describe('edit and remove', () => {
  it('sends only the changed fields', async () => {
    const { place, milk } = await setup()
    const id = await addEntry(ctx(), { itemId: milk, placeId: place, shopId: null, quantity: '1' })
    const before = (await peekBatch(db, 'h1', 100)).length
    await editEntry(ctx(), id, { quantity: '3' })
    const op = (await peekBatch(db, 'h1', 100)).slice(before)[0].op
    expect(op.fields).toEqual({ quantity: '3' })
    await editEntry(ctx(), id, {})
    expect((await peekBatch(db, 'h1', 100)).length).toBe(before + 1)
  })

  it('removes an entry by marking it removed, keeping history', async () => {
    const { place, milk } = await setup()
    const id = await addEntry(ctx(), { itemId: milk, placeId: place, shopId: null, quantity: '1' })
    await removeEntry(ctx(), id)
    expect((await db.entries.get(id))!.status).toBe('removed')
  })
})

describe('ticking', () => {
  it('ticks into the basket with a tick row, in one transaction, and unticks back', async () => {
    const { place, milk } = await setup()
    const id = await addEntry(ctx(), { itemId: milk, placeId: place, shopId: null, quantity: '1' })
    const before = (await peekBatch(db, 'h1', 100)).length
    await tick(ctx(), id)
    expect((await peekBatch(db, 'h1', 100)).slice(before).map((e) => e.op.table)).toEqual(['ticks', 'entries'])
    expect((await db.entries.get(id))!.status).toBe('in_basket')
    const ticks = await db.ticks.toArray()
    expect(ticks).toHaveLength(1)
    expect(ticks[0]).toMatchObject({ entry_id: id, user_id: 'u1', unticked_at: null })
    await untick(ctx(), id)
    expect((await db.entries.get(id))!.status).toBe('to_buy')
    expect((await db.ticks.toArray())[0].unticked_at).not.toBeNull()
  })

  it('tick, untick, tick leaves exactly one valid tick', async () => {
    const { place, milk } = await setup()
    const id = await addEntry(ctx(), { itemId: milk, placeId: place, shopId: null, quantity: '1' })
    await tick(ctx(), id); await untick(ctx(), id); await tick(ctx(), id)
    const valid = (await db.ticks.toArray()).filter((t) => t.unticked_at === null)
    expect(valid).toHaveLength(1)
    expect((await db.entries.get(id))!.status).toBe('in_basket')
  })

  it('lets anyone untick, and keeps the entry in the basket while someone else\'s tick is still valid', async () => {
    const { place, milk } = await setup()
    const id = await addEntry(ctx('u1'), { itemId: milk, placeId: place, shopId: null, quantity: '1' })
    await tick(ctx('u1'), id)
    await untick(ctx('u2'), id) // someone else taps it again: the only valid tick ends
    expect((await db.entries.get(id))!.status).toBe('to_buy')
    await tick(ctx('u1'), id)
    await db.ticks.put({ ...(await db.ticks.toArray()).find((t) => t.unticked_at === null)!, id: 'second', user_id: 'u2' })
    await untick(ctx('u1'), id) // u1's own tick ends; u2's remains
    expect((await db.entries.get(id))!.status).toBe('in_basket')
  })

  it('does nothing for an entry that is already ticked or not there', async () => {
    const { place, milk } = await setup()
    const id = await addEntry(ctx(), { itemId: milk, placeId: place, shopId: null, quantity: '1' })
    await tick(ctx(), id)
    const count = (await peekBatch(db, 'h1', 100)).length
    await tick(ctx(), id)
    await tick(ctx(), 'nope')
    expect((await peekBatch(db, 'h1', 100)).length).toBe(count)
  })

  it('records what was actually bought on the tick', async () => {
    const { place, milk } = await setup()
    const id = await addEntry(ctx(), { itemId: milk, placeId: place, shopId: null, quantity: '1' })
    await tick(ctx(), id)
    await setBoughtNote(ctx(), id, 'got Assam tea instead')
    expect((await db.ticks.toArray())[0].bought_note).toBe('got Assam tea instead')
  })
})

describe('finishing', () => {
  async function tenEntries() {
    const place = await addPlace(ctx(), 'NTUC')
    const ids: string[] = []
    for (let i = 0; i < 10; i++) {
      const item = await addItem(ctx(), { name: `Item ${i}`, categoryId: null, note: '', sources: [{ placeId: place, shopId: null }] })
      ids.push(await addEntry(ctx(), { itemId: item, placeId: place, shopId: null, quantity: '1' }))
    }
    for (const id of ids.slice(0, 8)) await tick(ctx(), id)
    return { place, ids }
  }

  it('with 10 entries and 8 ticked, clearing the 8 leaves exactly the 2 unbought', async () => {
    const { ids } = await tenEntries()
    const res = await finishShopping(ctx('u2'), { clear: ids.slice(0, 8), remove: [], move: [] })
    expect(res).toEqual({ cleared: 8, skipped: [] })
    expect((await byStatus('cleared')).map((e) => e.id).sort()).toEqual(ids.slice(0, 8).sort())
    expect((await byStatus('to_buy')).map((e) => e.id).sort()).toEqual(ids.slice(8).sort())
    expect(await byStatus('in_basket')).toEqual([])
    expect((await db.entries.get(ids[0]))).toMatchObject({ cleared_by: 'u2', clear_reason: 'finished' })
  })

  it('clears only what is listed, even if other entries are in the basket', async () => {
    const { ids } = await tenEntries()
    await finishShopping(ctx(), { clear: ids.slice(0, 5), remove: [], move: [] })
    expect((await byStatus('in_basket')).map((e) => e.id).sort()).toEqual(ids.slice(5, 8).sort())
  })

  it('skips a listed entry that is not in the basket and says so, rather than clearing it', async () => {
    const { ids } = await tenEntries()
    const res = await finishShopping(ctx(), { clear: [ids[0], ids[9]], remove: [], move: [] })
    expect(res).toEqual({ cleared: 1, skipped: [ids[9]] })
    expect((await db.entries.get(ids[9]))!.status).toBe('to_buy')
  })

  it('never touches entries of another place', async () => {
    const { ids } = await tenEntries()
    const other = await addPlace(ctx(), 'India')
    const item = await addItem(ctx(), { name: 'Atta', categoryId: null, note: '', sources: [] })
    const far = await addEntry(ctx(), { itemId: item, placeId: other, shopId: null, quantity: '1' })
    await tick(ctx(), far)
    await finishShopping(ctx(), { clear: ids.slice(0, 8), remove: [], move: [] })
    expect((await db.entries.get(far))!.status).toBe('in_basket')
  })

  it('removes and moves the others in the same finish', async () => {
    const { ids } = await tenEntries()
    const india = await addPlace(ctx(), 'India')
    await finishShopping(ctx(), { clear: ids.slice(0, 8), remove: [ids[8]], move: [{ id: ids[9], placeId: india, shopId: null }] })
    expect((await db.entries.get(ids[8]))!.status).toBe('removed')
    expect(await db.entries.get(ids[9])).toMatchObject({ status: 'to_buy', place_id: india })
    const item = (await db.entries.get(ids[9]))!.item_id as string
    expect(await db.sources.get(sourceId(item, india, null))).toBeDefined()
  })

  it('does it all as one waiting group of changes', async () => {
    const { ids } = await tenEntries()
    const before = (await peekBatch(db, 'h1', 1000)).length
    await finishShopping(ctx(), { clear: ids.slice(0, 8), remove: [], move: [] })
    expect((await peekBatch(db, 'h1', 1000)).length).toBe(before + 8)
  })
})

describe('putBack', () => {
  it('copies place, shop, quantity and note into a new open entry', async () => {
    const { other, milk } = await setup()
    const shop = await addShop(ctx(), other, 'Giant', '')
    const id = await addEntry(ctx(), { itemId: milk, placeId: other, shopId: shop, quantity: '2 packs', note: 'if cheap' })
    await tick(ctx(), id)
    await finishShopping(ctx(), { clear: [id], remove: [], move: [] })
    const fresh = await putBack(ctx(), id)
    expect(fresh).not.toBe(id)
    expect(await db.entries.get(fresh)).toMatchObject({ item_id: milk, place_id: other, shop_id: shop, quantity: '2 packs', note: 'if cheap', status: 'to_buy' })
    expect((await db.entries.get(id))!.status).toBe('cleared')
  })

  it('refuses when the item or place has been hidden since', async () => {
    const { place, milk } = await setup()
    const id = await addEntry(ctx(), { itemId: milk, placeId: place, shopId: null, quantity: '1' })
    await tick(ctx(), id)
    await finishShopping(ctx(), { clear: [id], remove: [], move: [] })
    await hideItem(ctx(), milk)
    await expect(putBack(ctx(), id)).rejects.toThrow(/item/i)
  })
})

describe('moveToList', () => {
  it('moves an open entry to another place and links the item there', async () => {
    const { place, other, milk } = await setup()
    const id = await addEntry(ctx(), { itemId: milk, placeId: place, shopId: null, quantity: '1' })
    await moveToList(ctx(), id, other, null)
    expect(await db.entries.get(id)).toMatchObject({ place_id: other, status: 'to_buy' })
  })
})

describe('everything queued is acceptable to the server', () => {
  it('passes the server\'s validation for a whole shopping scenario', async () => {
    const { place, other, milk } = await setup()
    const shop = await addShop(ctx(), place, 'Giant', 'note')
    const a = await addEntry(ctx(), { itemId: milk, placeId: place, shopId: shop, quantity: '2', note: 'x' })
    await editEntry(ctx(), a, { quantity: '3', note: 'y', shopId: null })
    await tick(ctx(), a); await setBoughtNote(ctx(), a, 'tea instead'); await untick(ctx(), a); await tick(ctx(), a)
    const more = await addEntry(ctx(), { itemId: milk, placeId: place, shopId: null, quantity: '1' })
    const tofu = await addItem(ctx(), { name: 'Tofu', categoryId: null, note: '', sources: [{ placeId: place, shopId: null }] })
    const entryId = await addEntry(ctx(), { itemId: tofu, placeId: place, shopId: null, quantity: '' })
    await moveToList(ctx(), more, other, null)
    await finishShopping(ctx(), { clear: [a], remove: [entryId], move: [] })
    await putBack(ctx(), a)
    await removeEntry(ctx(), (await findOpenEntry(ctx(), milk, place))!.id)
    await hideItemAndRemoveEntries(ctx(), milk)
    const queued = (await peekBatch(db, 'h1', 1000)).map((e) => e.op)
    expect(queued.length).toBeGreaterThan(20)
    for (const op of queued) expect(validateOp(op), `${op.table} ${JSON.stringify(op.fields)}`).toEqual({ ok: true, op })
  })
})

describe('a quick double tap', () => {
  it('ticks once and unticks once, however fast the taps come', async () => {
    const { place, milk } = await setup()
    const id = await addEntry(ctx(), { itemId: milk, placeId: place, shopId: null, quantity: '1' })
    await Promise.all([tick(ctx(), id), tick(ctx(), id)])
    expect((await db.ticks.toArray()).filter((t) => t.unticked_at === null)).toHaveLength(1)
    await Promise.all([untick(ctx(), id), untick(ctx(), id)])
    expect((await db.entries.get(id))!.status).toBe('to_buy')
    expect((await db.ticks.toArray()).filter((t) => t.unticked_at === null)).toHaveLength(0)
  })

  it('adds an item to a list once when added twice at the same moment', async () => {
    const { place, milk } = await setup()
    await Promise.all([addEntry(ctx(), { itemId: milk, placeId: place, shopId: null, quantity: '' }), addEntry(ctx(), { itemId: milk, placeId: place, shopId: null, quantity: '' })].map((p) => p.catch(() => undefined)))
    expect((await db.entries.toArray()).filter((e) => e.status === 'to_buy')).toHaveLength(1)
  })
})

describe('finishing: entries that were ticked but not bought', () => {
  async function ticked() {
    const { place, other, milk } = await setup()
    const rice = await addItem(ctx(), { name: 'Rice', categoryId: null, note: '', sources: [{ placeId: place, shopId: null }] })
    const a = await addEntry(ctx(), { itemId: milk, placeId: place, shopId: null, quantity: '1' })
    const b = await addEntry(ctx(), { itemId: rice, placeId: place, shopId: null, quantity: '2' })
    await tick(ctx(), a); await tick(ctx(), b)
    return { place, other, a, b }
  }
  const validTicks = async (id: string) => (await db.ticks.toArray()).filter((t) => t.entry_id === id && t.unticked_at === null)

  it('puts them back under To buy and ends their ticks, while the bought ones clear', async () => {
    const { a, b } = await ticked()
    const res = await finishShopping(ctx(), { clear: [a], unbuy: [b], remove: [], move: [] })
    expect(res.cleared).toBe(1)
    expect((await db.entries.get(a))!.status).toBe('cleared')
    expect(await db.entries.get(b)).toMatchObject({ status: 'to_buy', quantity: '2' })
    expect(await validTicks(b)).toHaveLength(0)
  })

  it('can be removed or moved to another list in the same step', async () => {
    const { other, a, b } = await ticked()
    await finishShopping(ctx(), { clear: [], unbuy: [a, b], remove: [a], move: [{ id: b, placeId: other, shopId: null }] })
    expect((await db.entries.get(a))!.status).toBe('removed')
    expect(await db.entries.get(b)).toMatchObject({ status: 'to_buy', place_id: other })
  })

  it('ignores entries that are not in the basket', async () => {
    const { place, milk } = await setup()
    const open = await addEntry(ctx(), { itemId: milk, placeId: place, shopId: null, quantity: '' })
    await finishShopping(ctx(), { clear: [], unbuy: [open], remove: [], move: [] })
    expect((await db.entries.get(open))!.status).toBe('to_buy')
    expect(await db.ticks.count()).toBe(0)
  })

  it('queues only changes the server accepts', async () => {
    const { other, a, b } = await ticked()
    await finishShopping(ctx(), { clear: [], unbuy: [a, b], remove: [a], move: [{ id: b, placeId: other, shopId: null }] })
    for (const e of await peekBatch(db, 'h1', 200)) expect(validateOp(e.op, 'u1')).toMatchObject({ ok: true })
  })
})

describe('one waiting entry per item per list, whatever the shop', () => {
  it('adding an item that is already waiting on that list under another shop returns the existing entry', async () => {
    const place = await addPlace(ctx(), 'Singapore')
    const s1 = await addShop(ctx(), place, 'Avighna', ''); const s2 = await addShop(ctx(), place, 'NTUC', '')
    const milk = await addItem(ctx(), { name: 'Milk', categoryId: null, note: '', sources: [{ placeId: place, shopId: s1 }, { placeId: place, shopId: s2 }] })
    const first = await addEntry(ctx(), { itemId: milk, placeId: place, shopId: s1, quantity: '' })
    const second = await addEntry(ctx(), { itemId: milk, placeId: place, shopId: s2, quantity: '' })
    expect(second).toBe(first)
    expect((await entries()).filter((e) => e.status === 'to_buy')).toHaveLength(1)
  })

  it('an entry with no shop and a request for a shop are the same list entry too', async () => {
    const place = await addPlace(ctx(), 'Singapore')
    const s1 = await addShop(ctx(), place, 'Avighna', '')
    const milk = await addItem(ctx(), { name: 'Milk', categoryId: null, note: '', sources: [{ placeId: place, shopId: null }, { placeId: place, shopId: s1 }] })
    const first = await addEntry(ctx(), { itemId: milk, placeId: place, shopId: null, quantity: '' })
    expect(await addEntry(ctx(), { itemId: milk, placeId: place, shopId: s1, quantity: '' })).toBe(first)
  })
})

describe('finishing: un-buying when someone else ticked the same entry too', () => {
  it('ends only my tick and leaves the entry in the basket with the other person\'s tick', async () => {
    const { place, milk } = await setup()
    const e = await addEntry(ctx(), { itemId: milk, placeId: place, shopId: null, quantity: '1' })
    await tick(ctx('u2'), e)
    const t0 = (await db.ticks.toArray()).find((x) => x.entry_id === e)!
    await db.ticks.add({ ...t0, id: `${t0.id}-mine`, user_id: 'u1', ticked_at: Number(t0.ticked_at) + 5 }) // u1 ticked it too (two phones, synced)
    await finishShopping(ctx('u1'), { clear: [], unbuy: [e], remove: [], move: [] })
    const valid = (await db.ticks.toArray()).filter((t) => t.entry_id === e && t.unticked_at === null)
    expect(valid.map((t) => t.user_id)).toEqual(['u2'])
    expect((await db.ticks.toArray()).find((t) => t.user_id === 'u1')!.unticked_at).not.toBeNull() // mine really was ended
    expect((await db.entries.get(e))!.status).toBe('in_basket')
  })
})

describe('moving onto a list that already has the item', () => {
  it('is refused with a message, and nothing changes', async () => {
    const { place, other, milk } = await setup()
    const a = await addEntry(ctx(), { itemId: milk, placeId: place, shopId: null, quantity: '2' })
    await addEntry(ctx(), { itemId: milk, placeId: other, shopId: null, quantity: '1' })
    await expect(moveToList(ctx(), a, other, null)).rejects.toThrow(/already on/i)
    expect(await db.entries.get(a)).toMatchObject({ place_id: place, status: 'to_buy' })
  })
})

describe('Undo of removing something that was already in the basket', () => {
  it('puts it back in the basket, not under To buy, so it is not ticked twice', async () => {
    const { place, milk } = await setup()
    const e = await addEntry(ctx(), { itemId: milk, placeId: place, shopId: null, quantity: '2' })
    await tick(ctx(), e)
    await removeEntry(ctx(), e)
    await restoreEntry(ctx(), e)
    expect((await db.entries.get(e))!.status).toBe('in_basket')
    expect((await db.ticks.toArray()).filter((t) => t.unticked_at === null)).toHaveLength(1)
  })
  it('still restores an untouched entry to To buy', async () => {
    const { place, milk } = await setup()
    const e = await addEntry(ctx(), { itemId: milk, placeId: place, shopId: null, quantity: '2' })
    await removeEntry(ctx(), e)
    await restoreEntry(ctx(), e)
    expect((await db.entries.get(e))!.status).toBe('to_buy')
  })
})

describe('Put back on list when its shop has been hidden since', () => {
  it('files it under Any shop instead of failing', async () => {
    const place = await addPlace(ctx(), 'Singapore'); const watsons = await addShop(ctx(), place, 'Watsons', '')
    const item = await addItem(ctx(), { name: 'Shampoo', categoryId: null, note: '', sources: [{ placeId: place, shopId: watsons }] })
    const e = await addEntry(ctx(), { itemId: item, placeId: place, shopId: watsons, quantity: '1' })
    await tick(ctx(), e); await finishShopping(ctx(), { clear: [e], remove: [], move: [] })
    await hideShop(ctx(), watsons)
    const again = await putBack(ctx(), e)
    expect(await db.entries.get(again)).toMatchObject({ status: 'to_buy', shop_id: '', quantity: '1' })
  })
})

describe('hiding an item that has things on lists', () => {
  it('takes waiting entries off, but keeps what was already bought (in the basket) as cleared so Recently bought still shows it', async () => {
    const { place, other, milk } = await setup()
    const waiting = await addEntry(ctx(), { itemId: milk, placeId: other, shopId: null, quantity: '1' })
    const bought = await addEntry(ctx(), { itemId: milk, placeId: place, shopId: null, quantity: '2' })
    await tick(ctx(), bought)
    await hideItemAndRemoveEntries(ctx(), milk)
    expect((await db.entries.get(waiting))!.status).toBe('removed')
    expect(await db.entries.get(bought)).toMatchObject({ status: 'cleared', clear_reason: 'finished', cleared_by: 'u1' })
    expect((await db.entries.get(bought))!.cleared_at).toBeGreaterThan(0)
  })
})

