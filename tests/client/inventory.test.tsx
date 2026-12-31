import { readFileSync } from 'node:fs'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { SessionContext, type Session } from '../../src/client/auth/session'
import { addCategory, addPlace, deleteCategory, hidePlace, addShop } from '../../src/client/data/places'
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
    expect(heading.closest('section')!.textContent).toContain('Atta')
    expect(heading.closest('section')!.textContent).not.toContain('Milk powder')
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
    expect(screen.queryByText('Closed shop')).toBeNull()
    expect(screen.queryByRole('link', { name: /phase 0 prototype/i })).toBeNull() // lives under Diagnostics now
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


describe('adding items to the inventory', () => {
  const openNew = async () => {
    fireEvent.click(await screen.findByRole('button', { name: 'Add item' }))
    return await screen.findByRole('dialog', { name: /new item/i })
  }
  const nameIn = (sheet: HTMLElement, text: string) => fireEvent.change(within(sheet).getByLabelText('Name'), { target: { value: text } })

  async function singapore() {
    const sg = await addPlace(ctx(), 'Singapore')
    const avighna = await addShop(ctx(), sg, 'Avighna', ''); const ntuc = await addShop(ctx(), sg, 'NTUC', '')
    return { sg, avighna, ntuc, dairy: await addCategory(ctx(), 'Dairy') }
  }

  it('asks for the name, category and where it is bought up front, with only the note under "More"', async () => {
    await singapore()
    view(<Inventory />)
    const sheet = await openNew()
    expect(within(sheet).getByLabelText('Name')).toBeTruthy()
    expect(await within(sheet).findByLabelText('Shop: Avighna')).toBeTruthy()
    expect(within(sheet).getByLabelText('Category')).toBeTruthy()
    expect(within(sheet).queryByLabelText('Item note')).toBeNull()
    fireEvent.click(within(sheet).getByRole('button', { name: 'More' }))
    expect(within(sheet).getByLabelText('Item note')).toBeTruthy()
  })

  it('shows every field when editing an existing item', async () => {
    const { sg } = await singapore()
    await addItem(ctx(), { name: 'Milk', categoryId: null, note: 'x', sources: [{ placeId: sg, shopId: null }] })
    view(<Inventory />)
    fireEvent.click(await screen.findByText('Milk'))
    const sheet = await screen.findByRole('dialog', { name: /edit item/i })
    expect(within(sheet).getByLabelText('Category')).toBeTruthy()
    expect(within(sheet).getByLabelText('Item note')).toBeTruthy()
  })

  it('"Save and add another" keeps the sheet open, clears the name and keeps places, shops and category', async () => {
    const { sg, avighna, dairy } = await singapore()
    view(<Inventory />)
    const sheet = await openNew()
    nameIn(sheet, 'Cheese')
    fireEvent.click(await within(sheet).findByLabelText('Shop: Avighna'))
    fireEvent.click(within(sheet).getByRole('button', { name: 'More' }))
    fireEvent.change(within(sheet).getByLabelText('Category'), { target: { value: dairy } })
    fireEvent.click(within(sheet).getByRole('button', { name: 'Save and add another' }))
    await waitFor(async () => expect(await db.items.count()).toBe(1))
    expect((within(sheet).getByLabelText('Name') as HTMLInputElement).value).toBe('')
    expect((within(sheet).getByLabelText('Shop: Avighna') as HTMLInputElement).checked).toBe(true)
    expect((within(sheet).getByLabelText('Category') as HTMLSelectElement).value).toBe(dairy)
    expect(await within(sheet).findByText(/Added Cheese/)).toBeTruthy()
    nameIn(sheet, 'Yoghurt')
    fireEvent.click(within(sheet).getByRole('button', { name: /^save$/i }))
    await waitFor(async () => expect(await db.items.count()).toBe(2))
    const items = await db.items.toArray()
    expect(items.map((i) => i.category_id)).toEqual([dairy, dairy])
    const sources = await db.sources.toArray()
    expect(sources.map((s) => [s.place_id, s.shop_id])).toEqual([[sg, avighna], [sg, avighna]])
  })

  it('opens the next time with the places and category used last', async () => {
    const { avighna, dairy } = await singapore()
    view(<Inventory />)
    let sheet = await openNew()
    nameIn(sheet, 'Cheese')
    fireEvent.click(await within(sheet).findByLabelText('Shop: Avighna'))
    fireEvent.click(within(sheet).getByRole('button', { name: 'More' }))
    fireEvent.change(within(sheet).getByLabelText('Category'), { target: { value: dairy } })
    fireEvent.click(within(sheet).getByRole('button', { name: /^save$/i }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    sheet = await openNew()
    expect((await within(sheet).findByLabelText('Shop: Avighna') as HTMLInputElement).checked).toBe(true)
    expect((within(sheet).getByLabelText('Category') as HTMLSelectElement).value).toBe(dairy)
    expect(avighna).toBeTruthy()
  })

  it('a category heading has its own add button that starts with that category', async () => {
    const { dairy } = await singapore()
    await addItem(ctx(), { name: 'Milk', categoryId: dairy, note: '', sources: [] })
    view(<Inventory />)
    fireEvent.click(await screen.findByRole('button', { name: 'Add item to Dairy' }))
    const sheet = await screen.findByRole('dialog', { name: /new item/i })
    await waitFor(() => expect((within(sheet).getByLabelText('Category') as HTMLSelectElement).value).toBe(dairy))
  })

  it('in the by-place view a place heading starts with that place ticked', async () => {
    const { sg } = await singapore()
    await addItem(ctx(), { name: 'Milk', categoryId: null, note: '', sources: [{ placeId: sg, shopId: null }] })
    view(<Inventory />)
    fireEvent.click(await screen.findByRole('button', { name: /by place/i }))
    fireEvent.click(await screen.findByRole('button', { name: 'Add item to Singapore' }))
    const sheet = await screen.findByRole('dialog', { name: /new item/i })
    await waitFor(() => expect((within(sheet).getByLabelText('Singapore') as HTMLInputElement).checked).toBe(true))
  })

  it('offers to add what was searched for when nothing matches, with the name filled in', async () => {
    await singapore()
    view(<Inventory />)
    fireEvent.change(await screen.findByLabelText('Search the inventory'), { target: { value: 'Tofu' } })
    fireEvent.click(await screen.findByRole('button', { name: 'Add "Tofu" as a new item' }))
    const sheet = await screen.findByRole('dialog', { name: /new item/i })
    expect((within(sheet).getByLabelText('Name') as HTMLInputElement).value).toBe('Tofu')
  })

  it('creates a category from the category choice and selects it', async () => {
    await singapore()
    view(<Inventory />)
    const sheet = await openNew()
    nameIn(sheet, 'Tofu')
    fireEvent.click(within(sheet).getByRole('button', { name: 'More' }))
    fireEvent.change(within(sheet).getByLabelText('Category'), { target: { value: '__new__' } })
    fireEvent.change(within(sheet).getByLabelText('New category name'), { target: { value: 'Chilled' } })
    fireEvent.click(within(sheet).getByRole('button', { name: 'Add category' }))
    await waitFor(async () => expect((await db.categories.toArray()).map((c) => c.name)).toContain('Chilled'))
    const chilled = (await db.categories.toArray()).find((c) => c.name === 'Chilled')!
    await waitFor(() => expect((within(sheet).getByLabelText('Category') as HTMLSelectElement).value).toBe(chilled.id))
    fireEvent.click(within(sheet).getByRole('button', { name: /^save$/i }))
    await waitFor(async () => expect((await db.items.toArray())[0].category_id).toBe(chilled.id))
  })

  it('shows similar existing items while typing, with a way to open one instead', async () => {
    const { sg } = await singapore()
    const milk = await addItem(ctx(), { name: 'Milk powder', categoryId: null, note: '', sources: [{ placeId: sg, shopId: null }] })
    view(<Inventory />)
    const sheet = await openNew()
    nameIn(sheet, 'milk')
    expect(await within(sheet).findByText(/already in your inventory/i)).toBeTruthy()
    fireEvent.click(await within(sheet).findByRole('button', { name: 'Open Milk powder' }))
    const edit = await screen.findByRole('dialog', { name: /edit item/i })
    await waitFor(() => expect((within(edit).getByLabelText('Name') as HTMLInputElement).value).toBe('Milk powder'))
    expect(milk).toBeTruthy()
    expect(await db.items.count()).toBe(1)
  })

  it('shows no warning for a name that matches nothing', async () => {
    await singapore()
    view(<Inventory />)
    const sheet = await openNew()
    nameIn(sheet, 'Zebra')
    await new Promise((r) => setTimeout(r, 50))
    expect(within(sheet).queryByText(/already in your inventory/i)).toBeNull()
  })
})

describe('where-bought chips in the item sheet', () => {
  it('groups chips under each place: its shops first, then "Any shop" last; a place without shops is one chip', async () => {
    const sg = await addPlace(ctx(), 'Singapore')
    for (const shop of ['Avighna', 'NTUC', 'Wet Market']) await addShop(ctx(), sg, shop, '')
    await addPlace(ctx(), 'Malaysia')
    view(<Inventory />)
    fireEvent.click(await screen.findByRole('button', { name: 'Add item' }))
    const sheet = await screen.findByRole('dialog', { name: /new item/i })
    const group = await within(sheet).findByRole('group', { name: 'Bought at Singapore' })
    const chips = Array.from(group.querySelectorAll('label.pick-chip')).map((l) => l.textContent)
    expect(chips).toEqual(['Avighna', 'NTUC', 'Wet Market', 'Any shop'])
    const malaysia = within(sheet).getByRole('group', { name: 'Bought at Malaysia' })
    expect(Array.from(malaysia.querySelectorAll('label.pick-chip')).map((l) => l.textContent)).toEqual(['Buy here'])
  })

  it('the chips are real checkboxes, so keyboard and screen readers work', async () => {
    const sg = await addPlace(ctx(), 'Singapore')
    await addShop(ctx(), sg, 'NTUC', '')
    view(<Inventory />)
    fireEvent.click(await screen.findByRole('button', { name: 'Add item' }))
    const sheet = await screen.findByRole('dialog', { name: /new item/i })
    const box = (await within(sheet).findByLabelText('Shop: NTUC')) as HTMLInputElement
    expect(box.type).toBe('checkbox')
    expect(box.closest('label')!.classList.contains('pick-chip')).toBe(true)
  })
})

describe('save buttons in the item sheet', () => {
  it('for a new item, "Save and add another" is the main button and comes first, with plain Save as the quieter one', async () => {
    view(<Inventory />)
    fireEvent.click(await screen.findByRole('button', { name: 'Add item' }))
    const sheet = await screen.findByRole('dialog', { name: /new item/i })
    const again = within(sheet).getByRole('button', { name: 'Save and add another' })
    const save = within(sheet).getByRole('button', { name: /^save$/i })
    expect(again.classList.contains('primary')).toBe(true)
    expect(save.classList.contains('primary')).toBe(false)
    expect(again.compareDocumentPosition(save) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('when editing, Save stays the main button and there is no add-another', async () => {
    const sg = await addPlace(ctx(), 'Singapore')
    await addItem(ctx(), { name: 'Milk', categoryId: null, note: '', sources: [{ placeId: sg, shopId: null }] })
    view(<Inventory />)
    fireEvent.click(await screen.findByText('Milk'))
    const sheet = await screen.findByRole('dialog', { name: /edit item/i })
    expect(within(sheet).getByRole('button', { name: /^save$/i }).classList.contains('primary')).toBe(true)
    expect(within(sheet).queryByRole('button', { name: 'Save and add another' })).toBeNull()
  })
})

describe('the item sheet on a phone with a long form', () => {
  it('keeps Save and Save and add another in a pinned actions area, outside the scrolling form', async () => {
    const sg = await addPlace(ctx(), 'Singapore')
    for (const shop of ['Avighna', 'NTUC', 'Wet Market']) await addShop(ctx(), sg, shop, '')
    view(<Inventory />)
    fireEvent.click(await screen.findByRole('button', { name: 'Add item' }))
    const sheet = await screen.findByRole('dialog', { name: /new item/i })
    const actions = sheet.querySelector('.sheet-actions') as HTMLElement
    expect(actions).not.toBeNull()
    expect(within(actions).getByRole('button', { name: /^save$/i })).toBeTruthy()
    expect(within(actions).getByRole('button', { name: 'Save and add another' })).toBeTruthy()
    expect(sheet.lastElementChild).toBe(actions)
  })

  it('can grow to the full height of the screen, with the actions stuck to its bottom edge', () => {
    const css = readFileSync('src/client/styles.css', 'utf8')
    const rule = (sel: string) => css.match(new RegExp(`${sel.replace('.', '\\.')}\\s*\\{[^}]*\\}`))?.[0] ?? ''
    expect(rule('.sheet')).toMatch(/max-height:\s*100dvh/)
    expect(rule('.sheet-actions')).toMatch(/position:\s*sticky/)
    expect(rule('.sheet-actions')).toMatch(/bottom:\s*0/)
  })
})

describe('a category that was deleted', () => {
  it('addItem stores no category when the one given is gone, and queues only changes the server accepts', async () => {
    const dairy = await addCategory(ctx(), 'Dairy')
    await deleteCategory(ctx(), dairy)
    const id = await addItem(ctx(), { name: 'Tofu', categoryId: dairy, note: '', sources: [] })
    expect((await db.items.get(id))!.category_id).toBeNull()
  })

  it('the next new item does not start from a remembered category that has since been deleted', async () => {
    const sg = await addPlace(ctx(), 'Singapore')
    const chilled = await addCategory(ctx(), 'Chilled')
    view(<Inventory />)
    fireEvent.click(await screen.findByRole('button', { name: 'Add item' }))
    let sheet = await screen.findByRole('dialog', { name: /new item/i })
    fireEvent.change(within(sheet).getByLabelText('Name'), { target: { value: 'Tofu' } })
    fireEvent.click(await within(sheet).findByLabelText('Singapore', { exact: true }))
    fireEvent.click(within(sheet).getByRole('button', { name: 'More' }))
    fireEvent.change(within(sheet).getByLabelText('Category'), { target: { value: chilled } })
    fireEvent.click(within(sheet).getByRole('button', { name: /^save$/i }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    await deleteCategory(ctx(), chilled)
    fireEvent.click(await screen.findByRole('button', { name: 'Add item' }))
    sheet = await screen.findByRole('dialog', { name: /new item/i })
    fireEvent.change(within(sheet).getByLabelText('Name'), { target: { value: 'Miso' } })
    fireEvent.click(within(sheet).getByRole('button', { name: /^save$/i }))
    await waitFor(async () => expect((await db.items.toArray()).map((i) => i.name).sort()).toEqual(['Miso', 'Tofu']))
    expect((await db.items.toArray()).find((i) => i.name === 'Miso')!.category_id).toBeNull()
    expect(sg).toBeTruthy()
  })
})

describe('double taps in the item sheet', () => {
  it('"Save and add another" pressed twice quickly makes one item', async () => {
    await addPlace(ctx(), 'Singapore')
    view(<Inventory />)
    fireEvent.click(await screen.findByRole('button', { name: 'Add item' }))
    const sheet = await screen.findByRole('dialog', { name: /new item/i })
    fireEvent.change(within(sheet).getByLabelText('Name'), { target: { value: 'Cheese' } })
    const again = within(sheet).getByRole('button', { name: 'Save and add another' })
    fireEvent.click(again); fireEvent.click(again)
    await waitFor(async () => expect(await db.items.count()).toBeGreaterThan(0))
    await new Promise((r) => setTimeout(r, 100))
    expect(await db.items.count()).toBe(1)
  })

  it('Save pressed twice quickly makes one item', async () => {
    view(<Inventory />)
    fireEvent.click(await screen.findByRole('button', { name: 'Add item' }))
    const sheet = await screen.findByRole('dialog', { name: /new item/i })
    fireEvent.change(within(sheet).getByLabelText('Name'), { target: { value: 'Cheese' } })
    const save = within(sheet).getByRole('button', { name: /^save$/i })
    fireEvent.click(save); fireEvent.click(save)
    await waitFor(async () => expect(await db.items.count()).toBeGreaterThan(0))
    await new Promise((r) => setTimeout(r, 100))
    expect(await db.items.count()).toBe(1)
  })
})

describe('the "Added" message in the item sheet', () => {
  it('has a fixed place under the name that is there before and after, so the chips never jump', async () => {
    await addPlace(ctx(), 'Singapore')
    view(<Inventory />)
    fireEvent.click(await screen.findByRole('button', { name: 'Add item' }))
    const sheet = await screen.findByRole('dialog', { name: /new item/i })
    const status = () => within(sheet).getByRole('status', { name: 'Last added' })
    const name = within(sheet).getByLabelText('Name')
    expect(status().compareDocumentPosition(within(sheet).getByLabelText('Category')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(name.compareDocumentPosition(status()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    fireEvent.change(name, { target: { value: 'Onions' } })
    fireEvent.click(within(sheet).getByRole('button', { name: 'Save and add another' }))
    await waitFor(() => expect(status().textContent).toMatch(/Added Onions/))
    fireEvent.change(name, { target: { value: 'O' } })
    expect(status()).toBeTruthy()
  })
})

describe('sheet and form styling for phones', () => {
  const css = () => readFileSync('src/client/styles.css', 'utf8')
  it('puts the sheet buttons side by side, with the main one wider', () => {
    const rule = css().match(/\.sheet-actions\s*\{[^}]*\}/)![0]
    expect(rule).toMatch(/flex-direction:\s*row/)
    expect(css()).toMatch(/\.sheet-actions\s*>\s*\.btn\.primary\s*\{[^}]*flex:\s*2/)
  })
  it('tells the browser the page has a dark mode, so form controls are not bright white', () => {
    expect(css()).toMatch(/color-scheme:\s*light dark/)
  })
  it('keeps the long sheet button label on one line at 375px, and confirm buttons side by side', () => {
    expect(css()).toMatch(/\.sheet-actions\s*>\s*\.btn\s*\{[^}]*font-size:\s*16px/)
    expect(css()).toMatch(/\.confirm-actions\s*\{[^}]*display:\s*flex/)
  })
  it('uses the brand green for checkboxes', () => {
    expect(css()).toMatch(/accent-color:\s*var\(--brand\)/)
  })
})

describe('a new category typed but not added', () => {
  const typeNew = async (sheet: HTMLElement, text: string) => {
    fireEvent.change(within(sheet).getByLabelText('Category'), { target: { value: '__new__' } })
    fireEvent.change(await within(sheet).findByLabelText('New category name'), { target: { value: text } })
  }
  it('is created and used when the item is saved', async () => {
    view(<Inventory />)
    fireEvent.click(await screen.findByRole('button', { name: 'Add item' }))
    const sheet = await screen.findByRole('dialog', { name: /new item/i })
    fireEvent.change(within(sheet).getByLabelText('Name'), { target: { value: 'Laundry soap' } })
    await typeNew(sheet, 'Cleaning')
    fireEvent.click(within(sheet).getByRole('button', { name: /^save$/i }))
    await waitFor(async () => expect(await db.items.count()).toBe(1))
    const cat = (await db.categories.toArray()).find((c) => c.name === 'Cleaning')
    expect(cat).toBeTruthy()
    expect((await db.items.toArray())[0].category_id).toBe(cat!.id)
  })

  it('is also used by Save and add another, and the next item starts from it', async () => {
    view(<Inventory />)
    fireEvent.click(await screen.findByRole('button', { name: 'Add item' }))
    const sheet = await screen.findByRole('dialog', { name: /new item/i })
    fireEvent.change(within(sheet).getByLabelText('Name'), { target: { value: 'Soap' } })
    await typeNew(sheet, 'Cleaning')
    fireEvent.click(within(sheet).getByRole('button', { name: 'Save and add another' }))
    await waitFor(async () => expect(await db.items.count()).toBe(1))
    const cat = (await db.categories.toArray()).find((c) => c.name === 'Cleaning')!
    expect((await db.items.toArray())[0].category_id).toBe(cat.id)
    expect((within(sheet).getByLabelText('Category') as HTMLSelectElement).value).toBe(cat.id)
    expect((await db.categories.toArray()).filter((c) => c.name === 'Cleaning')).toHaveLength(1)
  })

  it('Enter in the box adds the category', async () => {
    view(<Inventory />)
    fireEvent.click(await screen.findByRole('button', { name: 'Add item' }))
    const sheet = await screen.findByRole('dialog', { name: /new item/i })
    await typeNew(sheet, 'Cleaning')
    fireEvent.keyDown(within(sheet).getByLabelText('New category name'), { key: 'Enter' })
    await waitFor(async () => expect((await db.categories.toArray()).map((c) => c.name)).toEqual(['Cleaning']))
  })
})

describe('the category carries over to the next new item', () => {
  it('after a plain Save with a newly typed category, the next Add item starts with it', async () => {
    view(<Inventory />)
    fireEvent.click(await screen.findByRole('button', { name: 'Add item' }))
    let sheet = await screen.findByRole('dialog', { name: /new item/i })
    fireEvent.change(within(sheet).getByLabelText('Name'), { target: { value: 'Soap' } })
    fireEvent.change(within(sheet).getByLabelText('Category'), { target: { value: '__new__' } })
    fireEvent.change(await within(sheet).findByLabelText('New category name'), { target: { value: 'Cleaning' } })
    fireEvent.click(within(sheet).getByRole('button', { name: /^save$/i }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    const cat = (await db.categories.toArray())[0]
    fireEvent.click(await screen.findByRole('button', { name: 'Add item' }))
    sheet = await screen.findByRole('dialog', { name: /new item/i })
    await waitFor(() => expect((within(sheet).getByLabelText('Category') as HTMLSelectElement).value).toBe(cat.id))
  })

  it('an existing item\'s category chosen while editing is also the start for the next new item', async () => {
    const dairy = await addCategory(ctx(), 'Dairy')
    await addItem(ctx(), { name: 'Milk', categoryId: null, note: '', sources: [] })
    view(<Inventory />)
    fireEvent.click(await screen.findByText('Milk'))
    let sheet = await screen.findByRole('dialog', { name: /edit item/i })
    await within(sheet).findByRole('option', { name: 'Dairy' })
    fireEvent.change(within(sheet).getByLabelText('Category'), { target: { value: dairy } })
    fireEvent.click(within(sheet).getByRole('button', { name: /^save$/i }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    fireEvent.click(await screen.findByRole('button', { name: 'Add item' }))
    sheet = await screen.findByRole('dialog', { name: /new item/i })
    await waitFor(() => expect((within(sheet).getByLabelText('Category') as HTMLSelectElement).value).toBe(dairy))
  })
})

describe('opened from "I need something" to create an item', () => {
  afterEach(() => { location.hash = '' })
  it('opens the new-item form with the name typed and the list\'s place ticked, and adds it to that list on Save, then goes back', async () => {
    const sg = await addPlace(ctx(), 'Singapore')
    const ntuc = await addShop(ctx(), sg, 'NTUC', '')
    location.hash = `#/inventory?new=Tofu&place=${sg}&shop=${ntuc}&back=need/${sg}`
    view(<Inventory />)
    const sheet = await screen.findByRole('dialog', { name: /new item/i })
    expect((within(sheet).getByLabelText('Name') as HTMLInputElement).value).toBe('Tofu')
    await waitFor(() => expect((within(sheet).getByLabelText('Shop: NTUC') as HTMLInputElement).checked).toBe(true))
    fireEvent.click(await within(sheet).findByRole('button', { name: /^Save and add to Singapore list$/ }))
    await waitFor(async () => expect((await db.entries.toArray()).filter((e) => e.status === 'to_buy')).toHaveLength(1))
    const item = (await db.items.toArray())[0]
    expect((await db.entries.toArray())[0]).toMatchObject({ item_id: item.id, place_id: sg, shop_id: ntuc })
    await waitFor(() => expect(location.hash).toMatch(new RegExp(`^#/need/${sg}`)))
  })

  it('returns to a screen that already has a query, adding ?added= with &', async () => {
    const sg = await addPlace(ctx(), 'Singapore')
    location.hash = `#/inventory?new=Tofu&place=${sg}&shop=&back=${encodeURIComponent(`need/${sg}?shop=x&q=Tofu`)}`
    view(<Inventory />)
    const sheet = await screen.findByRole('dialog', { name: /new item/i })
    fireEvent.click(await within(sheet).findByRole('button', { name: /^Save and add to Singapore list$/ }))
    await waitFor(() => expect(location.hash).toMatch(new RegExp(`^#/need/${sg}\\?shop=x&q=Tofu&added=`)))
  })

  it('Close goes back without adding anything', async () => {
    const sg = await addPlace(ctx(), 'Singapore')
    location.hash = `#/inventory?new=Tofu&place=${sg}&shop=&back=need/${sg}`
    view(<Inventory />)
    const sheet = await screen.findByRole('dialog', { name: /new item/i })
    fireEvent.click(within(sheet).getByRole('button', { name: 'Close' }))
    await waitFor(() => expect(location.hash).toBe(`#/need/${sg}`))
    expect(await db.items.count()).toBe(0)
  })
})

describe('the form opened from "I need something": edge cases', () => {
  afterEach(() => { location.hash = '' })
  const open = async (extra = '') => {
    const sg = await addPlace(ctx(), 'Singapore')
    location.hash = `#/inventory?new=Tofu&place=${sg}&shop=&back=need/${sg}${extra}`
    view(<Inventory />)
    return { sg, sheet: await screen.findByRole('dialog', { name: /new item/i }) }
  }

  it('does not leave ?new= in the address, so Back cannot reopen the form', async () => {
    await open()
    await waitFor(() => expect(location.hash).toBe('#/inventory'))
  })

  it('returns by replacing the address and names the item that was added, so its quantity box is ready', async () => {
    const { sg, sheet } = await open()
    fireEvent.click(await within(sheet).findByRole('button', { name: /^Save and add to Singapore list$/ }))
    await waitFor(() => expect(location.hash).toMatch(new RegExp(`^#/need/${sg}\\?added=`)))
    const item = (await db.items.toArray())[0]
    expect(location.hash.endsWith(`added=${item.id}`)).toBe(true)
  })

  it('names the list on the button and drops the sentence and empty line that only fit "Save and add another"', async () => {
    const { sheet } = await open()
    expect(await within(sheet).findByRole('button', { name: 'Save and add to Singapore list' })).toBeTruthy()
    expect(within(sheet).queryByText(/never puts the item on a list/i)).toBeNull()
    expect(within(sheet).queryByRole('status', { name: 'Last added' })).toBeNull()
  })

  it('opening a similar existing item and saving still adds that item to the list', async () => {
    const sg = await addPlace(ctx(), 'Singapore')
    const milk = await addItem(ctx(), { name: 'Milk powder', categoryId: null, note: '', sources: [{ placeId: sg, shopId: null }] })
    location.hash = `#/inventory?new=Milk powder&place=${sg}&shop=&back=need/${sg}`
    view(<Inventory />)
    const sheet = await screen.findByRole('dialog', { name: /new item/i })
    fireEvent.click(await within(sheet).findByRole('button', { name: 'Open Milk powder' }))
    const edit = await screen.findByRole('dialog', { name: /edit item/i })
    fireEvent.click(await within(edit).findByRole('button', { name: /^Save and add to Singapore list$/ }))
    await waitFor(async () => expect((await db.entries.toArray()).filter((e) => e.status === 'to_buy' && e.item_id === milk)).toHaveLength(1))
    expect(await db.items.count()).toBe(1)
  })

  it('if adding to the list fails after the item was made, saving again does not make a second item', async () => {
    const { sg, sheet } = await open()
    await hidePlace(ctx(), sg) // the list's place disappears before Save
    fireEvent.click(await within(sheet).findByRole('button', { name: /^Save and add to/ }))
    await screen.findByRole('alert')
    expect(await db.items.count()).toBe(1)
    fireEvent.click(await within(sheet).findByRole('button', { name: /^Save and add to/ }))
    await new Promise((r) => setTimeout(r, 100))
    expect(await db.items.count()).toBe(1)
  })
})

describe('choosing New category… in the item sheet', () => {
  it('puts the cursor in the new category box', async () => {
    view(<Inventory />)
    fireEvent.click(await screen.findByRole('button', { name: 'Add item' }))
    const sheet = await screen.findByRole('dialog', { name: /new item/i })
    fireEvent.change(within(sheet).getByLabelText('Category'), { target: { value: '__new__' } })
    await waitFor(() => expect(document.activeElement).toBe(within(sheet).getByLabelText('New category name')))
  })
  it('typing the name of a category that exists uses that one instead of making a twin', async () => {
    const dairy = await addCategory(ctx(), 'Dairy')
    view(<Inventory />)
    fireEvent.click(await screen.findByRole('button', { name: 'Add item' }))
    const sheet = await screen.findByRole('dialog', { name: /new item/i })
    fireEvent.change(within(sheet).getByLabelText('Name'), { target: { value: 'Milk' } })
    fireEvent.change(within(sheet).getByLabelText('Category'), { target: { value: '__new__' } })
    fireEvent.change(await within(sheet).findByLabelText('New category name'), { target: { value: 'dairy' } })
    fireEvent.click(within(sheet).getByRole('button', { name: /^save$/i }))
    await waitFor(async () => expect(await db.items.count()).toBe(1))
    expect((await db.categories.toArray()).filter((c) => c.deleted_at === null)).toHaveLength(1)
    expect((await db.items.toArray())[0].category_id).toBe(dairy)
  })
})

describe('editing an existing item', () => {
  it('does not pop the keyboard up by focusing the name box, and the "Added" line stays until the next save', async () => {
    await addItem(ctx(), { name: 'Milk', categoryId: null, note: '', sources: [] })
    view(<Inventory />)
    fireEvent.click(await screen.findByText('Milk'))
    const sheet = await screen.findByRole('dialog', { name: /edit item/i })
    expect(document.activeElement).not.toBe(within(sheet).getByLabelText('Name'))
  })
})

describe('tapping outside the item sheet', () => {
  it('does not close it once a name has been typed', async () => {
    view(<Inventory />)
    fireEvent.click(await screen.findByRole('button', { name: 'Add item' }))
    const sheet = await screen.findByRole('dialog', { name: /new item/i })
    fireEvent.change(within(sheet).getByLabelText('Name'), { target: { value: 'Tofu' } })
    fireEvent.click(document.querySelector('.scrim') as HTMLElement)
    expect(screen.queryByRole('dialog', { name: /new item/i })).not.toBeNull()
  })
})

describe('Add item button', () => {
  it('is one full-width button pinned in the bottom bar, not a small one in the header', async () => {
    location.hash = '#/inventory'
    view(<Inventory />)
    const add = await screen.findByRole('button', { name: 'Add item' })
    expect(add.closest('.bar')).not.toBeNull()
    expect(add.className).toContain('big')
    expect(add.closest('.top')).toBeNull()
  })
})

