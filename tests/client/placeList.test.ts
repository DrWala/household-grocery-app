import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { addEntry, finishShopping, removeEntry, tick } from '../../src/client/data/entries'
import { addItem, hideItem } from '../../src/client/data/items'
import { loadPlanList, loadPlaceList, mergeAnyShop } from '../../src/client/data/placeList'
import { loadMembers, memberName, refreshMembers } from '../../src/client/data/members'
import { addCategory, addPlace, addShop, hideShop } from '../../src/client/data/places'
import { GroceryDb } from '../../src/client/db/db'

let db: GroceryDb
let n = 0
beforeEach(() => { db = new GroceryDb(`pl-${++n}-${Math.random()}`) })
const ctx = (userId = 'u1') => ({ db, householdId: 'h1', userId })
const names = new Map([['u1', 'Sam'], ['u2', 'Dad']])
const toBuyNames = async (place: string) => (await loadPlaceList(db, 'h1', place, names)).toBuy.flatMap((s) => s.categories.flatMap((c) => c.entries.map((e) => e.item.name)))

describe('grouping (spec 3.4)', () => {
  it('shows no shop heading for a place without shops and no category heading when there is only one', async () => {
    const place = await addPlace(ctx(), 'NTUC')
    const item = await addItem(ctx(), { name: 'Milk', categoryId: null, note: '', sources: [{ placeId: place, shopId: null }] })
    await addEntry(ctx(), { itemId: item, placeId: place, shopId: null, quantity: '2' })
    const list = await loadPlaceList(db, 'h1', place, names)
    expect(list.toBuy).toHaveLength(1)
    expect(list.toBuy[0].showShopName).toBe(false)
    expect(list.toBuy[0].categories[0].showName).toBe(false)
  })

  it('groups by shop then category, with shop notes, an "Any shop" group last and Other last', async () => {
    const place = await addPlace(ctx(), 'Malaysia')
    const giant = await addShop(ctx(), place, 'Giant', 'closes at 10')
    const dairy = await addCategory(ctx(), 'Dairy'); const veg = await addCategory(ctx(), 'Veg')
    const mk = async (name: string, cat: string | null, shop: string | null) => {
      const item = await addItem(ctx(), { name, categoryId: cat, note: '', sources: [{ placeId: place, shopId: shop }] })
      await addEntry(ctx(), { itemId: item, placeId: place, shopId: shop, quantity: '' })
    }
    await mk('Milk', dairy, giant); await mk('Kale', veg, giant); await mk('Misc', null, giant); await mk('Salt', null, null)
    const list = await loadPlaceList(db, 'h1', place, names)
    expect(list.toBuy.map((s) => [s.shopName, s.shopNote, s.showShopName])).toEqual([['Giant', 'closes at 10', true], ['Any shop', '', true]])
    expect(list.toBuy[0].categories.map((c) => [c.name, c.showName])).toEqual([['Dairy', true], ['Veg', true], ['Other', true]])
  })

  it('reads "8 of 10" progress and puts ticked entries in the basket with the ticker\'s name, oldest tick first', async () => {
    const place = await addPlace(ctx(), 'NTUC')
    const ids: string[] = []
    for (let i = 0; i < 10; i++) {
      const item = await addItem(ctx(), { name: `Item ${i}`, categoryId: null, note: '', sources: [{ placeId: place, shopId: null }] })
      ids.push(await addEntry(ctx(), { itemId: item, placeId: place, shopId: null, quantity: '' }))
    }
    for (const id of ids.slice(0, 7)) { await tick(ctx('u1'), id); await new Promise((r) => setTimeout(r, 2)) } // distinct milliseconds, so "oldest first" is well defined
    await tick(ctx('u2'), ids[7])
    const list = await loadPlaceList(db, 'h1', place, names)
    expect(list.progress).toEqual({ done: 8, total: 10 })
    expect(list.basket).toHaveLength(8)
    expect(list.basket[7].tickedBy).toBe('Dad')
    expect(list.basket[0].tickedBy).toBe('Sam')
    expect(list.toBuy.flatMap((s) => s.categories.flatMap((c) => c.entries))).toHaveLength(2)
  })

  it('shows someone whose name is not known yet as "Someone"', async () => {
    const place = await addPlace(ctx(), 'NTUC')
    const item = await addItem(ctx(), { name: 'Milk', categoryId: null, note: '', sources: [{ placeId: place, shopId: null }] })
    const id = await addEntry(ctx(), { itemId: item, placeId: place, shopId: null, quantity: '' })
    await tick(ctx('stranger'), id)
    expect((await loadPlaceList(db, 'h1', place, names)).basket[0].tickedBy).toBe('Someone')
  })

  it('keeps an entry of a hidden item on screen, marked hidden, so nothing vanishes while it is open', async () => {
    const place = await addPlace(ctx(), 'NTUC')
    const item = await addItem(ctx(), { name: 'Milk', categoryId: null, note: 'full cream', sources: [{ placeId: place, shopId: null }] })
    await addEntry(ctx(), { itemId: item, placeId: place, shopId: null, quantity: '1', note: 'blue cap' })
    await db.items.update(item, { hidden_at: Date.now() }) // hidden on another phone after this entry was added
    const e = (await loadPlaceList(db, 'h1', place, names)).toBuy[0].categories[0].entries[0]
    expect(e).toMatchObject({ itemHidden: true, quantity: '1', note: 'blue cap', itemNote: 'full cream' })
  })

  it('does not show removed or cleared entries in the to-buy list or the basket', async () => {
    const place = await addPlace(ctx(), 'NTUC')
    const a = await addItem(ctx(), { name: 'A', categoryId: null, note: '', sources: [{ placeId: place, shopId: null }] })
    const b = await addItem(ctx(), { name: 'B', categoryId: null, note: '', sources: [{ placeId: place, shopId: null }] })
    const ea = await addEntry(ctx(), { itemId: a, placeId: place, shopId: null, quantity: '' })
    const eb = await addEntry(ctx(), { itemId: b, placeId: place, shopId: null, quantity: '' })
    await removeEntry(ctx(), ea)
    await tick(ctx(), eb); await finishShopping(ctx(), { clear: [eb], remove: [], move: [] })
    const list = await loadPlaceList(db, 'h1', place, names)
    expect(list.toBuy).toEqual([]); expect(list.basket).toEqual([]); expect(list.progress).toEqual({ done: 0, total: 0 })
  })
})

describe('an item tagged for two places', () => {
  it('appears only on the list that was chosen, and the plan view labels the other', async () => {
    const ntuc = await addPlace(ctx(), 'NTUC'); const malaysia = await addPlace(ctx(), 'Malaysia')
    const item = await addItem(ctx(), { name: 'Milk powder', categoryId: null, note: '', sources: [{ placeId: ntuc, shopId: null }, { placeId: malaysia, shopId: null }] })
    await addEntry(ctx(), { itemId: item, placeId: malaysia, shopId: null, quantity: '1' })
    expect(await toBuyNames(ntuc)).toEqual([])
    expect(await toBuyNames(malaysia)).toEqual(['Milk powder'])
    const plan = await loadPlanList(db, 'h1', ntuc, names)
    const view = plan.flatMap((s) => s.categories.flatMap((c) => c.items))[0]
    expect(view).toMatchObject({ onThisList: null, onOtherList: { placeName: 'Malaysia' } })
  })
})

describe('plan list (spec 3.3)', () => {
  it('lists every non-hidden item that can be bought here, adds nothing, and flags what is on this list', async () => {
    const place = await addPlace(ctx(), 'NTUC')
    const a = await addItem(ctx(), { name: 'Apples', categoryId: null, note: '', sources: [{ placeId: place, shopId: null }] })
    const b = await addItem(ctx(), { name: 'Bread', categoryId: null, note: '', sources: [{ placeId: place, shopId: null }] })
    const hidden = await addItem(ctx(), { name: 'Old thing', categoryId: null, note: '', sources: [{ placeId: place, shopId: null }] })
    await hideItem(ctx(), hidden)
    expect(await db.entries.count()).toBe(0)
    const e = await addEntry(ctx(), { itemId: b, placeId: place, shopId: null, quantity: '2 loaves' })
    const items = (await loadPlanList(db, 'h1', place, names)).flatMap((s) => s.categories.flatMap((c) => c.items))
    expect(items.map((i) => i.item.name)).toEqual(['Apples', 'Bread'])
    expect(items[0].onThisList).toBeNull()
    expect(items[1].onThisList).toMatchObject({ id: e, quantity: '2 loaves' })
    expect(a).toBeTruthy()
  })

  it('shows when, where and by whom an item was last bought, and its at-home note', async () => {
    const place = await addPlace(ctx(), 'NTUC')
    const item = await addItem(ctx(), { name: 'Milk', categoryId: null, note: '', sources: [{ placeId: place, shopId: null }] })
    const e = await addEntry(ctx('u1'), { itemId: item, placeId: place, shopId: null, quantity: '' })
    await tick(ctx('u2'), e)
    await finishShopping(ctx('u1'), { clear: [e], remove: [], move: [] })
    const v = (await loadPlanList(db, 'h1', place, names)).flatMap((s) => s.categories.flatMap((c) => c.items))[0]
    expect(v.lastBought).toMatchObject({ placeName: 'NTUC', person: 'Dad' })
    expect(typeof v.lastBought!.at).toBe('number')
    expect(v.onThisList).toBeNull()
    expect(v).toMatchObject({ atHome: '', atHomeUpdatedAt: null })
  })
})

describe('members (names for ticks)', () => {
  it('stores the member list when online and still returns it with the network down', async () => {
    const ok = async () => new Response(JSON.stringify([{ id: 'u1', name: 'Sam' }, { id: 'u2', name: 'Dad' }]), { status: 200 })
    await refreshMembers(db, 'h1', ok as unknown as typeof fetch)
    const down = async () => { throw new TypeError('offline') }
    await refreshMembers(db, 'h1', down as unknown as typeof fetch)
    const map = await loadMembers(db, 'h1')
    expect(memberName(map, 'u2')).toBe('Dad')
    expect(memberName(map, 'nobody')).toBe('Someone')
  })

  it('keeps the old list when the server says no', async () => {
    await refreshMembers(db, 'h1', (async () => new Response(JSON.stringify([{ id: 'u1', name: 'Sam' }]))) as unknown as typeof fetch)
    await refreshMembers(db, 'h1', (async () => new Response('{}', { status: 403 })) as unknown as typeof fetch)
    expect(memberName(await loadMembers(db, 'h1'), 'u1')).toBe('Sam')
  })
})

describe('an item with both a particular shop and "any shop" at one place', () => {
  it('shows once, under the particular shop', async () => {
    const place = await addPlace(ctx(), 'Singapore')
    const ntuc = await addShop(ctx(), place, 'NTUC', '')
    await addItem(ctx(), { name: 'Rice', categoryId: null, note: '', sources: [{ placeId: place, shopId: null }, { placeId: place, shopId: ntuc }] })
    const groups = await loadPlanList(db, 'h1', place, names)
    const rows = groups.flatMap((g) => g.categories.flatMap((c) => c.items.map(() => g.shopName)))
    expect(rows).toEqual(['NTUC'])
  })
  it('still shows under Any shop when that is its only link', async () => {
    const place = await addPlace(ctx(), 'Singapore')
    await addShop(ctx(), place, 'NTUC', '')
    await addItem(ctx(), { name: 'Rice', categoryId: null, note: '', sources: [{ placeId: place, shopId: null }] })
    const groups = await loadPlanList(db, 'h1', place, names)
    expect(groups.flatMap((g) => g.categories.flatMap((c) => c.items))).toHaveLength(1)
  })
})

describe('a single-shop view (merging "Any shop" in)', () => {
  async function two() {
    const place = await addPlace(ctx(), 'Singapore'); const ntuc = await addShop(ctx(), place, 'NTUC', 'blue card'); const avighna = await addShop(ctx(), place, 'Avighna', '')
    const add = async (name: string, shop: string | null) => addEntry(ctx(), { itemId: await addItem(ctx(), { name, categoryId: null, note: '', sources: [{ placeId: place, shopId: shop }] }), placeId: place, shopId: shop, quantity: '' })
    await add('Milk', ntuc); await add('Eggs', avighna); await add('Sugar', null)
    return { place, ntuc, avighna }
  }
  it('puts the shop\'s entries and the Any-shop ones in one group named for the shop, with its note', async () => {
    const { place, ntuc } = await two()
    const merged = mergeAnyShop((await loadPlaceList(db, 'h1', place, names)).toBuy, ntuc, 'entries', { name: 'NTUC', note: 'blue card' })
    expect(merged).toHaveLength(1)
    expect(merged[0]).toMatchObject({ shopId: ntuc, shopName: 'NTUC', shopNote: 'blue card' })
    expect(merged[0].categories.flatMap((c) => c.entries.map((e) => e.item.name))).toEqual(['Milk', 'Sugar'])
  })
  it('makes the group even when the shop itself has nothing, and shows nothing when neither has anything', async () => {
    const { place, avighna, ntuc } = await two()
    const groups = (await loadPlaceList(db, 'h1', place, names)).toBuy
    expect(mergeAnyShop(groups.filter((g) => g.shopId !== ntuc), ntuc, 'entries', { name: 'NTUC', note: '' })[0].categories.flatMap((c) => c.entries.map((e) => e.item.name))).toEqual(['Sugar'])
    expect(mergeAnyShop([], avighna, 'entries', { name: 'Avighna', note: '' })).toEqual([])
  })
  it('works the same on the plan list, which calls its entries items', async () => {
    const { place, ntuc } = await two()
    const merged = mergeAnyShop(await loadPlanList(db, 'h1', place, names), ntuc, 'items', { name: 'NTUC', note: '' })
    expect(merged.flatMap((g) => g.categories.flatMap((c) => c.items.map((i) => i.item.name)))).toEqual(['Milk', 'Sugar'])
  })
})

describe('a hidden shop on the plan list', () => {
  it('is not offered: no heading, and an item linked only to it is not listed under it', async () => {
    const place = await addPlace(ctx(), 'Singapore'); const watsons = await addShop(ctx(), place, 'Watsons', ''); const ntuc = await addShop(ctx(), place, 'NTUC', '')
    await addItem(ctx(), { name: 'Shampoo', categoryId: null, note: '', sources: [{ placeId: place, shopId: watsons }] })
    await addItem(ctx(), { name: 'Rice', categoryId: null, note: '', sources: [{ placeId: place, shopId: ntuc }] })
    await hideShop(ctx(), watsons)
    const groups = await loadPlanList(db, 'h1', place, names)
    expect(groups.map((g) => g.shopName)).toEqual(['NTUC', 'Any shop']) // Shampoo is reachable under Any shop, not under a shop that is hidden
  })
})

