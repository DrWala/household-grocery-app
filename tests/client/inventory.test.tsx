import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { SessionContext, type Session } from '../../src/client/auth/session'
import { addPlace, hidePlace, addShop } from '../../src/client/data/places'
import { addItem, editItem, hideItem, linkSource, unlinkSource } from '../../src/client/data/items'
import { GroceryDb } from '../../src/client/db/db'
import { countPending, peekBatch } from '../../src/client/db/outbox'
import { Inventory } from '../../src/client/screens/Inventory'
import { Lists } from '../../src/client/screens/Lists'
import { fuzzyFilter } from '../../src/shared/fuzzy'
import { sourceId } from '../../src/shared/sync/schema'

let db: GroceryDb
let n = 0
beforeEach(() => { db = new GroceryDb(`inv-${++n}-${Math.random()}`) })
const ctx = (householdId = 'h1') => ({ db, householdId, userId: 'u1' })
const session = (): Session => ({
  user: { id: 'u1', name: 'Sam' }, households: [{ id: 'h1', name: 'Our home' }], db,
  signOut: async () => {}, signedOut: () => {}, refresh: () => {}, activeHouseholdId: 'h1', setActiveHouseholdId: () => {},
})
const view = (ui: React.ReactElement) => render(<SessionContext.Provider value={session()}>{ui}</SessionContext.Provider>)

async function twoPlaces() {
  return { ntuc: await addPlace(ctx(), 'NTUC'), india: await addPlace(ctx(), 'India') }
}

describe('items and sources (data layer)', () => {
  it('adds an item with two sources as one item change and two source changes, together', async () => {
    const { ntuc, india } = await twoPlaces()
    const before = await countPending(db, 'h1')
    const id = await addItem(ctx(), { name: 'Milk powder', categoryId: null, note: '', sources: [{ placeId: ntuc, shopId: null }, { placeId: india, shopId: null }] })
    const added = (await peekBatch(db, 'h1', 20)).slice(before)
    expect(added.map((e) => e.op.table)).toEqual(['items', 'sources', 'sources'])
    expect(added[1].op.rowId).toBe(sourceId(id, ntuc, null))
    expect(await db.items.get(id)).toMatchObject({ name: 'Milk powder', hidden_at: null })
    expect(await db.sources.count()).toBe(2)
  })

  it('adds nothing at all when one source points at a place that is not there', async () => {
    const { ntuc } = await twoPlaces()
    const before = await countPending(db, 'h1')
    await expect(addItem(ctx(), { name: 'Rice', categoryId: null, note: '', sources: [{ placeId: ntuc, shopId: null }, { placeId: 'nope', shopId: null }] })).rejects.toThrow(/place/i)
    expect(await countPending(db, 'h1')).toBe(before)
    expect(await db.items.count()).toBe(0)
  })

  it('refuses a blank name', async () => {
    await expect(addItem(ctx(), { name: ' ', categoryId: null, note: '', sources: [] })).rejects.toThrow(/type a name/i)
  })

  it('makes one source row when the same link is made twice (two phones, same id)', async () => {
    const { ntuc } = await twoPlaces()
    const id = await addItem(ctx(), { name: 'Rice', categoryId: null, note: '', sources: [] })
    await linkSource(ctx(), id, ntuc, null)
    await linkSource(ctx(), id, ntuc, null)
    expect(await db.sources.count()).toBe(1)
    expect((await db.sources.toArray())[0].id).toBe(sourceId(id, ntuc, null))
  })

  it('unlinks with a deletion and links again later', async () => {
    const { ntuc } = await twoPlaces()
    const id = await addItem(ctx(), { name: 'Rice', categoryId: null, note: '', sources: [{ placeId: ntuc, shopId: null }] })
    await unlinkSource(ctx(), id, ntuc, null)
    expect((await db.sources.toArray())[0].deleted_at).not.toBeNull()
    await linkSource(ctx(), id, ntuc, null)
    expect((await db.sources.toArray())[0].deleted_at).toBeNull()
  })

  it('links to a shop of the place', async () => {
    const { india } = await twoPlaces()
    const shop = await addShop(ctx(), india, 'D Mart', '')
    const id = await addItem(ctx(), { name: 'Atta', categoryId: null, note: '', sources: [{ placeId: india, shopId: shop }] })
    expect((await db.sources.toArray())[0]).toMatchObject({ item_id: id, place_id: india, shop_id: shop })
  })

  it('edits an item', async () => {
    const id = await addItem(ctx(), { name: 'Rice', categoryId: null, note: '', sources: [] })
    await editItem(ctx(), id, { name: 'Basmati rice', note: 'long grain' })
    expect(await db.items.get(id)).toMatchObject({ name: 'Basmati rice', note: 'long grain' })
  })
})

describe('fuzzy search', () => {
  it('finds "Milk powder" for "mlik" and for "powd"', () => {
    const names = ['Rice', 'Milk powder', 'Bananas']
    expect(fuzzyFilter(names, (n) => n, 'mlik')).toEqual(['Milk powder'])
    expect(fuzzyFilter(names, (n) => n, 'powd')).toEqual(['Milk powder'])
  })
})

describe('Inventory screen', () => {
  it('searches forgivingly and leaves hidden items out of the results but keeps their sources', async () => {
    const { ntuc } = await twoPlaces()
    await addItem(ctx(), { name: 'Milk powder', categoryId: null, note: '', sources: [{ placeId: ntuc, shopId: null }] })
    const rice = await addItem(ctx(), { name: 'Rice', categoryId: null, note: '', sources: [{ placeId: ntuc, shopId: null }] })
    view(<Inventory />)
    fireEvent.change(await screen.findByLabelText('Search the inventory'), { target: { value: 'mlik' } })
    expect(await screen.findByText('Milk powder')).toBeTruthy()
    expect(screen.queryByText('Rice')).toBeNull()
    fireEvent.change(screen.getByLabelText('Search the inventory'), { target: { value: '' } })
    await hideItem(ctx(), rice)
    await waitFor(() => expect(screen.queryByRole('button', { name: /^Rice/ })).toBeNull())
    expect(await screen.findByRole('button', { name: 'Show Rice again' })).toBeTruthy() // listed under Hidden items
    expect(await db.sources.where('item_id').equals(rice).count().catch(async () => (await db.sources.toArray()).filter((s) => s.item_id === rice).length)).toBe(1)
  })

  it('browses by place', async () => {
    const { ntuc, india } = await twoPlaces()
    await addItem(ctx(), { name: 'Milk powder', categoryId: null, note: '', sources: [{ placeId: ntuc, shopId: null }] })
    await addItem(ctx(), { name: 'Atta', categoryId: null, note: '', sources: [{ placeId: india, shopId: null }] })
    view(<Inventory />)
    fireEvent.click(await screen.findByRole('button', { name: /by place/i }))
    const heading = await screen.findByRole('heading', { name: 'India' })
    expect(heading.parentElement!.textContent).toContain('Atta')
    expect(heading.parentElement!.textContent).not.toContain('Milk powder')
  })

  it('adds an item with the places it can be bought at', async () => {
    await twoPlaces()
    view(<Inventory />)
    fireEvent.click(await screen.findByRole('button', { name: /add item/i }))
    const sheet = await screen.findByRole('dialog', { name: /new item/i })
    fireEvent.change(within(sheet).getByLabelText('Name'), { target: { value: 'Tea bags' } })
    fireEvent.click(await within(sheet).findByLabelText('India'))
    fireEvent.click(within(sheet).getByRole('button', { name: /^save$/i }))
    await waitFor(async () => expect((await db.items.toArray()).map((i) => i.name)).toEqual(['Tea bags']))
    expect(await db.sources.count()).toBe(1)
    expect(await screen.findByText('Tea bags')).toBeTruthy()
  })

  it('says what is wrong instead of saving a blank item', async () => {
    view(<Inventory />)
    fireEvent.click(await screen.findByRole('button', { name: /add item/i }))
    const sheet = await screen.findByRole('dialog', { name: /new item/i })
    fireEvent.click(within(sheet).getByRole('button', { name: /^save$/i }))
    expect(await within(sheet).findByRole('alert')).toBeTruthy()
    expect(await db.items.count()).toBe(0)
  })
})

describe('Edit sheet only sends what was changed', () => {
  const itemOps = async () => (await peekBatch(db, 'h1', 100)).map((e) => e.op).filter((o) => o.table === 'items')

  async function openFor(nameText: string) {
    const { ntuc } = await twoPlaces()
    await addItem(ctx(), { name: nameText, categoryId: null, note: 'plain', sources: [{ placeId: ntuc, shopId: null }] })
    view(<Inventory />)
    fireEvent.click(await screen.findByText(nameText))
    return await screen.findByRole('dialog', { name: /edit item/i })
  }

  it('sends no item change at all when nothing was changed', async () => {
    const sheet = await openFor('Milk')
    const before = (await itemOps()).length
    fireEvent.click(within(sheet).getByRole('button', { name: /^save$/i }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect((await itemOps()).length).toBe(before)
  })

  it('sends only the name when only the name was changed, so someone else\'s note edit survives', async () => {
    const sheet = await openFor('Milk')
    const before = (await itemOps()).length
    fireEvent.change(within(sheet).getByLabelText('Name'), { target: { value: 'Milk powder' } })
    fireEvent.click(within(sheet).getByRole('button', { name: /^save$/i }))
    await waitFor(async () => expect((await itemOps()).length).toBe(before + 1))
    expect((await itemOps()).at(-1)!.fields).toEqual({ name: 'Milk powder' })
  })

  it('sends no item change when only the places were changed', async () => {
    const sheet = await openFor('Milk')
    const before = (await itemOps()).length
    fireEvent.click(await within(sheet).findByLabelText('India'))
    fireEvent.click(within(sheet).getByRole('button', { name: /^save$/i }))
    await waitFor(async () => expect(await db.sources.count()).toBe(2))
    expect((await itemOps()).length).toBe(before)
  })
})

describe('Lists screen', () => {
  it('shows only real, visible places, how many items can be bought there, and where the shopping lists will be', async () => {
    const { ntuc, india } = await twoPlaces()
    const gone = await addPlace(ctx(), 'Closed shop')
    await addItem(ctx(), { name: 'Milk powder', categoryId: null, note: '', sources: [{ placeId: ntuc, shopId: null }, { placeId: india, shopId: null }] })
    await addItem(ctx(), { name: 'Rice', categoryId: null, note: '', sources: [{ placeId: ntuc, shopId: null }] })
    const hiddenItem = await addItem(ctx(), { name: 'Old thing', categoryId: null, note: '', sources: [{ placeId: ntuc, shopId: null }] })
    await hideItem(ctx(), hiddenItem)
    await hidePlace(ctx(), gone)
    view(<Lists />)
    const card = (await screen.findByText('NTUC')).closest('.card') as HTMLElement
    expect(card.textContent).toContain('2 items')
    expect(screen.getByText('India').closest('.card')!.textContent).toContain('1 item')
    expect(screen.queryByText('Closed shop')).toBeNull()
    expect(screen.getByRole('link', { name: /phase 0 prototype/i }).getAttribute('href')).toBe('#/proto')
  })

  it('invites the person to add places when there are none', async () => {
    view(<Lists />)
    expect(await screen.findByText(/add a place in settings/i)).toBeTruthy()
  })
})

describe('choosing shops for an item', () => {
  async function malaysia() {
    const place = await addPlace(ctx(), 'Malaysia')
    const giant = await addShop(ctx(), place, 'Giant', ''); const watsons = await addShop(ctx(), place, 'Watsons', '')
    return { place, giant, watsons }
  }

  it('lets a new item be tied to particular shops of a place, and not to "any shop"', async () => {
    const { place, giant, watsons } = await malaysia()
    view(<Inventory />)
    fireEvent.click(await screen.findByRole('button', { name: /add item/i }))
    const sheet = await screen.findByRole('dialog', { name: /new item/i })
    fireEvent.change(within(sheet).getByLabelText('Name'), { target: { value: 'Soap' } })
    fireEvent.click(await within(sheet).findByLabelText('Shop: Watsons'))
    fireEvent.click(within(sheet).getByRole('button', { name: /^save$/i }))
    await waitFor(async () => expect(await db.sources.count()).toBe(1))
    const s = (await db.sources.toArray())[0]
    expect(s).toMatchObject({ place_id: place, shop_id: watsons })
    expect(s.shop_id).not.toBe(giant)
  })

  it('shows the shops an existing item is tied to, and un-ticking one unlinks only that shop', async () => {
    const { place, giant, watsons } = await malaysia()
    const item = await addItem(ctx(), { name: 'Soap', categoryId: null, note: '', sources: [{ placeId: place, shopId: giant }, { placeId: place, shopId: watsons }] })
    view(<Inventory />)
    fireEvent.click(await screen.findByRole('button', { name: /Soap/ }))
    const sheet = await screen.findByRole('dialog', { name: /edit item/i })
    expect(((await within(sheet).findByLabelText('Shop: Giant')) as HTMLInputElement).checked).toBe(true)
    fireEvent.click(within(sheet).getByLabelText('Shop: Giant'))
    fireEvent.click(within(sheet).getByRole('button', { name: /^save$/i }))
    await waitFor(async () => expect((await db.sources.toArray()).filter((s) => s.deleted_at === null)).toHaveLength(1))
    const left = (await db.sources.toArray()).find((s) => s.deleted_at === null)!
    expect(left).toMatchObject({ item_id: item, shop_id: watsons })
  })

  it('keeps plain "any shop" linking for a place, and offers no shop boxes for a place without shops', async () => {
    await malaysia(); await addPlace(ctx(), 'NTUC')
    view(<Inventory />)
    fireEvent.click(await screen.findByRole('button', { name: /add item/i }))
    const sheet = await screen.findByRole('dialog', { name: /new item/i })
    await within(sheet).findByLabelText('Shop: Giant')
    expect(within(sheet).queryAllByLabelText(/^Shop:/)).toHaveLength(2)
    fireEvent.change(within(sheet).getByLabelText('Name'), { target: { value: 'Rice' } })
    fireEvent.click(within(sheet).getByLabelText('NTUC'))
    fireEvent.click(within(sheet).getByRole('button', { name: /^save$/i }))
    await waitFor(async () => expect((await db.sources.toArray())[0]).toMatchObject({ shop_id: '' }))
  })
})

describe('place and shop boxes in the item sheet', () => {
  it('ticking a shop unticks "any shop" for that place, and ticking the place unticks its shops', async () => {
    const place = await addPlace(ctx(), 'Malaysia')
    await addShop(ctx(), place, 'Giant', ''); await addShop(ctx(), place, 'Watsons', '')
    view(<Inventory />)
    fireEvent.click(await screen.findByRole('button', { name: /add item/i }))
    const sheet = await screen.findByRole('dialog', { name: /new item/i })
    const box = (label: string) => within(sheet).getByLabelText(label) as HTMLInputElement
    await within(sheet).findByLabelText('Shop: Giant')
    fireEvent.click(box('Malaysia'))
    expect(box('Malaysia').checked).toBe(true)
    fireEvent.click(box('Shop: Giant'))
    expect(box('Shop: Giant').checked).toBe(true)
    expect(box('Malaysia').checked).toBe(false)
    fireEvent.click(box('Shop: Watsons'))
    expect(box('Shop: Giant').checked && box('Shop: Watsons').checked).toBe(true)
    fireEvent.click(box('Malaysia'))
    expect(box('Malaysia').checked).toBe(true)
    expect(box('Shop: Giant').checked || box('Shop: Watsons').checked).toBe(false)
  })

  it('does not say "(only this shop)" any more', async () => {
    const place = await addPlace(ctx(), 'Malaysia'); await addShop(ctx(), place, 'Giant', '')
    view(<Inventory />)
    fireEvent.click(await screen.findByRole('button', { name: /add item/i }))
    await screen.findByLabelText('Shop: Giant')
    expect(screen.queryByText(/only this shop/i)).toBeNull()
  })
})
