import { readFileSync } from 'node:fs'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SessionContext, type Session } from '../../src/client/auth/session'
import { addEntry, finishShopping, hideItemAndRemoveEntries, removeEntry, tick } from '../../src/client/data/entries'
import { canHide } from '../../src/client/data/guards'
import { addItem, hideItem } from '../../src/client/data/items'
import { editShop, addCategory, addPlace, addShop, hidePlace, hideShop, unhideShop, ValidationError } from '../../src/client/data/places'
import { GroceryDb } from '../../src/client/db/db'
import { countPending, peekBatch } from '../../src/client/db/outbox'
import { Inventory } from '../../src/client/screens/Inventory'
import { Settings } from '../../src/client/screens/Settings'

let db: GroceryDb
let n = 0
beforeEach(() => {
  db = new GroceryDb(`guard-${++n}-${Math.random()}`)
  vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('offline') }))
})
afterEach(() => { vi.unstubAllGlobals(); document.body.innerHTML = '' })
const ctx = () => ({ db, householdId: 'h1', userId: 'u1' })
const session = (): Session => ({
  user: { id: 'u1', name: 'Sam' }, households: [{ id: 'h1', name: 'Our home' }], db,
  signOut: async () => {}, signedOut: () => {}, refresh: () => {}, activeHouseholdId: 'h1', setActiveHouseholdId: () => {},
})
const wrap = (ui: React.ReactElement) => render(<SessionContext.Provider value={session()}>{ui}</SessionContext.Provider>)

async function listWith(count: number) {
  const place = await addPlace(ctx(), 'NTUC')
  const ids: string[] = []; const items: string[] = []
  for (let i = 0; i < count; i++) {
    const item = await addItem(ctx(), { name: `Item ${i}`, categoryId: null, note: '', sources: [{ placeId: place, shopId: null }] })
    items.push(item); ids.push(await addEntry(ctx(), { itemId: item, placeId: place, shopId: null, quantity: '' }))
  }
  return { place, ids, items }
}

describe('canHide', () => {
  it('refuses to hide a place while things are on its list, counting the basket too, and says how many', async () => {
    const { place, ids } = await listWith(3)
    await tick(ctx(), ids[0])
    expect(await canHide(ctx(), 'place', place)).toEqual({ ok: false, openEntries: 3, message: '3 items are still on this list. Move or remove them first.' })
  })

  it('says "1 item is" for one', async () => {
    const { place } = await listWith(1)
    expect((await canHide(ctx(), 'place', place) as { message: string }).message).toBe('1 item is still on this list. Move or remove it first.')
  })

  it('allows hiding once everything was removed or cleared, in any mix', async () => {
    const { place, ids } = await listWith(3)
    await removeEntry(ctx(), ids[0])
    await tick(ctx(), ids[1]); await finishShopping(ctx(), { clear: [ids[1]], remove: [ids[2]], move: [] })
    expect(await canHide(ctx(), 'place', place)).toEqual({ ok: true })
  })

  it('guards shops and items the same way', async () => {
    const place = await addPlace(ctx(), 'Malaysia')
    const shop = await addShop(ctx(), place, 'Giant', '')
    const item = await addItem(ctx(), { name: 'Soap', categoryId: null, note: '', sources: [{ placeId: place, shopId: shop }] })
    await addEntry(ctx(), { itemId: item, placeId: place, shopId: shop, quantity: '' })
    expect((await canHide(ctx(), 'shop', shop) as { openEntries: number }).openEntries).toBe(1)
    expect((await canHide(ctx(), 'item', item) as { message: string }).message).toMatch(/still on 1 list/i)
  })
})

describe('hiding is refused with nothing changed', () => {
  it('hidePlace, hideShop and hideItem throw a message and queue nothing', async () => {
    const place = await addPlace(ctx(), 'Malaysia')
    const shop = await addShop(ctx(), place, 'Giant', '')
    const item = await addItem(ctx(), { name: 'Soap', categoryId: null, note: '', sources: [{ placeId: place, shopId: shop }] })
    await addEntry(ctx(), { itemId: item, placeId: place, shopId: shop, quantity: '' })
    const before = await countPending(db, 'h1')
    await expect(hidePlace(ctx(), place)).rejects.toBeInstanceOf(ValidationError)
    await expect(hideShop(ctx(), shop)).rejects.toThrow(/still on/)
    await expect(hideItem(ctx(), item)).rejects.toThrow(/still on/)
    expect(await countPending(db, 'h1')).toBe(before)
    expect((await db.places.get(place))!.hidden_at).toBeNull()
    expect((await db.items.get(item))!.hidden_at).toBeNull()
  })

  it('hideItemAndRemoveEntries removes its entries and hides it in one transaction', async () => {
    const { items, ids } = await listWith(2)
    const before = (await peekBatch(db, 'h1', 100)).length
    await hideItemAndRemoveEntries(ctx(), items[0])
    expect((await peekBatch(db, 'h1', 100)).slice(before).map((e) => e.op.table)).toEqual(['entries', 'items'])
    expect((await db.entries.get(ids[0]))!.status).toBe('removed')
    expect((await db.items.get(items[0]))!.hidden_at).not.toBeNull()
    expect((await db.entries.get(ids[1]))!.status).toBe('to_buy')
  })

  it('a shop can be shown again after hiding', async () => {
    const place = await addPlace(ctx(), 'Malaysia')
    const shop = await addShop(ctx(), place, 'Giant', '')
    await hideShop(ctx(), shop)
    expect((await db.shops.get(shop))!.hidden_at).not.toBeNull()
    await unhideShop(ctx(), shop)
    expect((await db.shops.get(shop))!.hidden_at).toBeNull()
  })
})

/** Settings rows start closed; open every one so the controls inside can be used. */
const openAll = async (min = 2) => { await waitFor(() => expect(screen.getAllByRole('button', { expanded: false }).length).toBeGreaterThanOrEqual(min)); for (const b of screen.getAllByRole('button', { expanded: false })) fireEvent.click(b) }

describe('Settings shop rows with long names', () => {
  const css = readFileSync('src/client/styles.css', 'utf8')
  it('give the name a line of its own and keep each button on one line, so nothing wraps mid-label', () => {
    expect(css.match(/\.shop-block \.inline-rename\s*\{[^}]*\}/)?.[0]).toMatch(/display:\s*contents/)
    expect(css.match(/\.shop-block \.inline-rename b\s*\{[^}]*\}/)?.[0]).toMatch(/flex:\s*1 1 100%/)
    expect(css.match(/\.shop-block \.row\s*\{[^}]*\}/)?.[0]).toMatch(/flex-wrap:\s*wrap/)
    expect(css.match(/\.btn\.small\s*\{[^}]*\}/)?.[0]).toMatch(/white-space:\s*nowrap/)
  })
})

describe('Settings Back', () => {
  it('has a Back to Lists button, since there is no tab bar', async () => {
    wrap(<Settings />)
    const before = history.length
    fireEvent.click(await screen.findByRole('button', { name: /^← Lists$/ }))
    expect(location.hash).toBe('#/')
    expect(history.length).toBe(before)
  })
})

describe('Settings', () => {
  it('shows the reason and keeps the place when hiding is refused', async () => {
    const { place } = await listWith(2)
    wrap(<Settings />)
    await openAll()
    fireEvent.click(await screen.findByRole('button', { name: /hide NTUC/i }))
    fireEvent.click(await screen.findByRole('button', { name: 'Yes, hide it' }))
    expect((await screen.findByText('2 items are still on this list. Move or remove them first.'))).toBeTruthy()
    expect((await db.places.get(place))!.hidden_at).toBeNull()
  })

  it('offers to open the list when hiding a place is refused, so the person can move or remove things', async () => {
    const { place } = await listWith(2)
    wrap(<Settings />)
    await openAll()
    fireEvent.click(await screen.findByRole('button', { name: /hide NTUC/i }))
    fireEvent.click(await screen.findByRole('button', { name: 'Yes, hide it' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Open that list' }))
    expect(location.hash).toBe(`#/place/${place}`)
  })
  it('offers to open that shop\'s list when hiding a shop is refused', async () => {
    const place = await addPlace(ctx(), 'Singapore'); const shop = await addShop(ctx(), place, 'NTUC', '')
    const item = await addItem(ctx(), { name: 'Milk', categoryId: null, note: '', sources: [{ placeId: place, shopId: shop }] })
    await addEntry(ctx(), { itemId: item, placeId: place, shopId: shop, quantity: '' })
    wrap(<Settings />)
    await openAll()
    fireEvent.click(await screen.findByRole('button', { name: 'Hide shop NTUC' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Yes, hide it' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Open that list' }))
    expect(location.hash).toBe(`#/place/${place}?shop=${shop}`)
  })
  it('does not offer it when hiding worked', async () => {
    const place = await addPlace(ctx(), 'Empty'); await addShop(ctx(), place, 'Spare', '')
    wrap(<Settings />)
    await openAll()
    fireEvent.click(await screen.findByRole('button', { name: 'Hide shop Spare' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Yes, hide it' }))
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Hide shop Spare' })).toBeNull())
    expect(screen.queryByRole('button', { name: 'Open that list' })).toBeNull()
  })

  it('renames a place, a shop and a category', async () => {
    const place = await addPlace(ctx(), 'NTUC')
    const shop = await addShop(ctx(), place, 'Giant', '')
    const cat = await addCategory(ctx(), 'Dairy')
    wrap(<Settings />)
    await openAll()
    for (const [label, newName] of [['NTUC', 'FairPrice'], ['shop Giant', 'Giant Hyper'], ['Dairy', 'Milk things']] as const) {
      fireEvent.click(await screen.findByRole('button', { name: `Rename ${label}` }))
      fireEvent.change(await screen.findByLabelText(`New name for ${label}`), { target: { value: newName } })
      fireEvent.click(screen.getByRole('button', { name: 'Save name' }))
      await waitFor(() => expect(screen.queryByLabelText(`New name for ${label}`)).toBeNull())
    }
    expect((await db.places.get(place))!.name).toBe('FairPrice')
    expect((await db.shops.get(shop))!.name).toBe('Giant Hyper')
    expect((await db.categories.get(cat))!.name).toBe('Milk things')
  })

  it('refuses a blank name with a message', async () => {
    await addPlace(ctx(), 'NTUC')
    wrap(<Settings />)
    await openAll()
    fireEvent.click(await screen.findByRole('button', { name: 'Rename NTUC' }))
    fireEvent.change(await screen.findByLabelText('New name for NTUC'), { target: { value: ' ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save name' }))
    expect(await screen.findByText(/type a name/i)).toBeTruthy()
  })

  it('starts with places and categories closed, showing only a name and a count', async () => {
    const place = await addPlace(ctx(), 'Malaysia')
    await addShop(ctx(), place, 'Giant', ''); await addShop(ctx(), place, 'Lotus', '')
    await addCategory(ctx(), 'Dairy')
    wrap(<Settings />)
    const head = await screen.findByRole('button', { name: /^Malaysia/ })
    await waitFor(() => expect(screen.getByRole('button', { name: /^Malaysia/ }).textContent).toMatch(/2 shops/))
    expect(head.getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByLabelText('New shop in Malaysia')).toBeNull()
    expect(screen.queryByLabelText('New category name')).toBeNull()
    fireEvent.click(head)
    expect(await screen.findByLabelText('New shop in Malaysia')).toBeTruthy()
    // the note box is behind "Add note" until there is a note
    expect(screen.queryByLabelText('Note for shop Giant')).toBeNull()
    expect(screen.getAllByRole('button', { name: 'Add note' })).toHaveLength(2)
  })

  it('shows a refused shop hide right under that shop', async () => {
    const { place } = await listWith(2)
    const shop = await addShop(ctx(), place, 'Giant', '')
    const item = await addItem(ctx(), { name: 'Rice', categoryId: null, note: '', sources: [{ placeId: place, shopId: shop }] })
    await addEntry(ctx(), { itemId: item, placeId: place, shopId: shop, quantity: '' })
    wrap(<Settings />)
    await openAll()
    fireEvent.click(await screen.findByRole('button', { name: 'Hide shop Giant' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Yes, hide it' }))
    const alert = await screen.findByRole('alert')
    expect(alert.closest('.shop-block')?.textContent).toMatch(/Giant/)
    expect((await db.shops.get(shop))!.hidden_at).toBeNull()
  })

  it('shows the place name once inside its card, with the shop note labelled and Add note beside Hide', async () => {
    const place = await addPlace(ctx(), 'Malaysia')
    const giant = await addShop(ctx(), place, 'Giant', ''); await addShop(ctx(), place, 'Lotus', '')
    await editShop(ctx(), giant, { note: 'blue card' })
    wrap(<Settings />)
    await openAll()
    const card = (await screen.findByRole('button', { name: /^Malaysia/ })).closest('.card') as HTMLElement
    expect(within(card).getAllByText('Malaysia')).toHaveLength(1)
    expect(within(card).getByRole('button', { name: 'Rename Malaysia' })).toBeTruthy()
    const giantBlock = (await within(card).findByLabelText('Note for shop Giant')).closest('.shop-block') as HTMLElement
    expect(within(giantBlock).getByText('Note')).toBeTruthy()
    const lotus = within(card).getByRole('button', { name: 'Hide shop Lotus' }).closest('.shop-block') as HTMLElement
    expect(lotus.querySelector('.row')!.contains(within(lotus).getByRole('button', { name: 'Add note' }))).toBe(true)
  })

  it('hides a shop with nothing on it and shows it again from the hidden shops', async () => {
    const place = await addPlace(ctx(), 'Malaysia')
    const shop = await addShop(ctx(), place, 'Giant', '')
    wrap(<Settings />)
    await openAll()
    fireEvent.click(await screen.findByRole('button', { name: 'Hide shop Giant' }))
    expect((await db.shops.get(shop))!.hidden_at).toBeNull() // asks first
    fireEvent.click(await screen.findByRole('button', { name: 'Yes, hide it' }))
    await waitFor(async () => expect((await db.shops.get(shop))!.hidden_at).not.toBeNull())
    fireEvent.click(await screen.findByRole('button', { name: 'Show shop Giant again' }))
    await waitFor(async () => expect((await db.shops.get(shop))!.hidden_at).toBeNull())
  })
})

describe('Inventory hiding', () => {
  it('asks before hiding an item and does nothing if you say no', async () => {
    const place = await addPlace(ctx(), 'NTUC')
    const item = await addItem(ctx(), { name: 'Rice', categoryId: null, note: '', sources: [{ placeId: place, shopId: null }] })
    wrap(<Inventory />)
    fireEvent.click(await screen.findByRole('button', { name: /Rice/ }))
    fireEvent.click(await screen.findByRole('button', { name: 'Hide this item' }))
    expect(await screen.findByText(/Hide Rice\?/)).toBeTruthy()
    expect((await db.items.get(item))!.hidden_at).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByText(/Hide Rice\?/)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Hide this item' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Yes, hide it' }))
    await waitFor(async () => expect((await db.items.get(item))!.hidden_at).not.toBeNull())
  })

  it('explains an item that is still on a list and offers to take it off and hide it', async () => {
    const { items, ids } = await listWith(1)
    wrap(<Inventory />)
    fireEvent.click(await screen.findByRole('button', { name: /Item 0/ }))
    fireEvent.click(await screen.findByRole('button', { name: 'Hide this item' }))
    const dialog = await screen.findByRole('dialog')
    expect(await within(dialog).findByText(/still on 1 list/i)).toBeTruthy()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Take it off the list and hide it' }))
    await waitFor(async () => expect((await db.items.get(items[0]))!.hidden_at).not.toBeNull())
    expect((await db.entries.get(ids[0]))!.status).toBe('removed')
  })

  it('lists hidden items so they can be shown again', async () => {
    const place = await addPlace(ctx(), 'NTUC')
    const item = await addItem(ctx(), { name: 'Rice', categoryId: null, note: '', sources: [{ placeId: place, shopId: null }] })
    await hideItem(ctx(), item)
    wrap(<Inventory />)
    fireEvent.click(await screen.findByRole('button', { name: 'Show Rice again' }))
    await waitFor(async () => expect((await db.items.get(item))!.hidden_at).toBeNull())
  })
})
