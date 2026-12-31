import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SessionContext, type Session } from '../../src/client/auth/session'
import { addEntry, finishShopping, tick } from '../../src/client/data/entries'
import { addItem, hideItem } from '../../src/client/data/items'
import { addPlace, addShop, setShowAtHome } from '../../src/client/data/places'
import { GroceryDb } from '../../src/client/db/db'
import { Need } from '../../src/client/screens/Need'

let db: GroceryDb
let n = 0
beforeEach(async () => {
  db = new GroceryDb(`plan-${++n}-${Math.random()}`)
  await db.meta.put({ key: 'members:h1', value: [{ id: 'u1', name: 'Sam' }, { id: 'u2', name: 'Dad' }] })
  vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('offline') }))
})
afterEach(() => { vi.unstubAllGlobals(); document.body.innerHTML = '' })
const ctx = (userId = 'u1') => ({ db, householdId: 'h1', userId })
const session = (): Session => ({
  user: { id: 'u1', name: 'Sam' }, households: [{ id: 'h1', name: 'Our home' }], db,
  signOut: async () => {}, signedOut: () => {}, refresh: () => {}, activeHouseholdId: 'h1', setActiveHouseholdId: () => {},
})
const view = (placeId?: string) => render(<SessionContext.Provider value={session()}><Need placeId={placeId} /></SessionContext.Provider>)

async function setup() {
  const ntuc = await addPlace(ctx(), 'NTUC'); const malaysia = await addPlace(ctx(), 'Malaysia')
  const apples = await addItem(ctx(), { name: 'Apples', categoryId: null, note: '', sources: [{ placeId: ntuc, shopId: null }] })
  const bread = await addItem(ctx(), { name: 'Bread', categoryId: null, note: '', sources: [{ placeId: ntuc, shopId: null }, { placeId: malaysia, shopId: null }] })
  const old = await addItem(ctx(), { name: 'Old thing', categoryId: null, note: '', sources: [{ placeId: ntuc, shopId: null }] })
  await hideItem(ctx(), old)
  return { ntuc, malaysia, apples, bread }
}

describe('default view header and switching', () => {
  it('is titled "Plan shopping list" when opened from the Lists home', async () => {
    await setup()
    location.hash = '#/need'
    view()
    await screen.findByRole('heading', { name: 'Plan shopping list' })
  })
  it('is titled "Add to list" with a short Back button', async () => {
    const { ntuc } = await setup()
    view(ntuc)
    await screen.findByRole('heading', { name: 'Add to list' })
    fireEvent.click(screen.getByRole('button', { name: /^← Back$/ }))
    await waitFor(() => expect(location.hash).toBe(`#/place/${ntuc}`))
  })

  it('switches to flat search results when typing, and back to the grouped list when the search is cleared', async () => {
    const place = await addPlace(ctx(), 'Malaysia')
    const giant = await addShop(ctx(), place, 'Giant', '')
    await addItem(ctx(), { name: 'Soap', categoryId: null, note: '', sources: [{ placeId: place, shopId: giant }] })
    view(place)
    expect(await screen.findByRole('heading', { name: /Giant/ })).toBeTruthy()
    const box = screen.getByRole('searchbox', { name: 'Search items' })
    fireEvent.change(box, { target: { value: 'soa' } })
    await waitFor(() => expect(screen.queryByRole('heading', { name: /Giant/ })).toBeNull())
    expect(screen.getByRole('button', { name: /^Soap/ })).toBeTruthy()
    fireEvent.change(box, { target: { value: '' } })
    expect(await screen.findByRole('heading', { name: /Giant/ })).toBeTruthy()
  })

  it('tapping an item under a shop heading files the entry under that shop', async () => {
    const place = await addPlace(ctx(), 'Malaysia')
    const giant = await addShop(ctx(), place, 'Giant', ''); const watsons = await addShop(ctx(), place, 'Watsons', '')
    const soap = await addItem(ctx(), { name: 'Soap', categoryId: null, note: '', sources: [{ placeId: place, shopId: watsons }] })
    view(place)
    fireEvent.click(await screen.findByRole('button', { name: /^Soap/ }))
    await screen.findByLabelText('Quantity for Soap')
    expect((await db.entries.toArray())[0]).toMatchObject({ item_id: soap, shop_id: watsons })
    expect(giant).toBeTruthy()
  })
})

describe('browsing what can be bought here', () => {
  it('lists what can be bought here without adding anything, and leaves hidden items out', async () => {
    const { ntuc } = await setup()
    view(ntuc)
    expect(await screen.findByRole('button', { name: /^Apples/ })).toBeTruthy()
    expect(screen.getByRole('button', { name: /^Bread/ })).toBeTruthy()
    expect(screen.queryByText(/Old thing/)).toBeNull()
    expect(await db.entries.count()).toBe(0)
  })

  it('tapping an item adds it and moves the cursor to its quantity box; the quantity is saved when leaving the box', async () => {
    const { ntuc, apples } = await setup()
    view(ntuc)
    fireEvent.click(await screen.findByRole('button', { name: /^Apples/ }))
    const box = await screen.findByLabelText('Quantity for Apples')
    await waitFor(() => expect(document.activeElement).toBe(box))
    fireEvent.change(box, { target: { value: '6' } })
    fireEvent.blur(box)
    await waitFor(async () => expect((await db.entries.toArray())[0]).toMatchObject({ item_id: apples, place_id: ntuc, quantity: '6', status: 'to_buy' }))
    expect(await db.entries.count()).toBe(1)
  })

  it('shows the quantity already on the list, and tapping the item again takes it off', async () => {
    const { ntuc, apples } = await setup()
    await addEntry(ctx(), { itemId: apples, placeId: ntuc, shopId: null, quantity: '4' })
    view(ntuc)
    const box = await screen.findByLabelText('Quantity for Apples')
    expect((box as HTMLInputElement).value).toBe('4')
    fireEvent.click(screen.getByRole('button', { name: /^Apples/ }))
    await waitFor(async () => expect((await db.entries.toArray())[0].status).toBe('removed'))
    await waitFor(() => expect(screen.queryByLabelText('Quantity for Apples')).toBeNull())
  })

  it('says which list an item is already on', async () => {
    const { ntuc, malaysia, bread } = await setup()
    await addEntry(ctx(), { itemId: bread, placeId: malaysia, shopId: null, quantity: '3' })
    view(ntuc)
    expect((await screen.findByRole('button', { name: /^Bread/ })).textContent).toMatch(/Already on Malaysia list \(3\)/)
  })

  it('shows when, where and by whom something was last bought', async () => {
    const { ntuc, apples } = await setup()
    const e = await addEntry(ctx(), { itemId: apples, placeId: ntuc, shopId: null, quantity: '' })
    await tick(ctx('u2'), e)
    await finishShopping(ctx(), { clear: [e], remove: [], move: [] })
    view(ntuc)
    await screen.findByRole('button', { name: /^Apples/ })
    // names arrive from the phone's saved member list a moment after the first paint
    await waitFor(() => expect(screen.getByRole('button', { name: /^Apples/ }).textContent).toMatch(/Last bought .* at NTUC by Dad/))
  })

  it('keeps shops as headings when the place has them', async () => {
    const place = await addPlace(ctx(), 'Malaysia')
    const giant = await addShop(ctx(), place, 'Giant', 'closes at 10')
    await addItem(ctx(), { name: 'Soap', categoryId: null, note: '', sources: [{ placeId: place, shopId: giant }] })
    view(place)
    expect((await screen.findByRole('heading', { name: /Giant/ })).textContent).toContain('closes at 10')
  })
})

describe('at home quantity', () => {
  it('is not shown unless the place has it switched on', async () => {
    const { ntuc } = await setup()
    view(ntuc)
    await screen.findByRole('button', { name: /^Apples/ })
    expect(screen.queryByLabelText(/at home quantity/i)).toBeNull()
  })

  it('is a free-text box that saves with its update time, shown as "updated"', async () => {
    const { ntuc, apples } = await setup()
    await setShowAtHome(ctx(), ntuc, true)
    view(ntuc)
    const boxes = await screen.findAllByLabelText(/at home quantity/i)
    fireEvent.change(boxes[0], { target: { value: '2 bags' } })
    fireEvent.blur(boxes[0])
    await waitFor(async () => expect(await db.items.get(apples)).toMatchObject({ at_home: '2 bags', at_home_updated_at: expect.any(Number) }))
    expect(await screen.findByText(/updated just now/i)).toBeTruthy()
  })
})

describe('typing while names refresh', () => {
  it('keeps what is being typed when the saved member list is refreshed in the background', async () => {
    const { ntuc, apples } = await setup()
    await setShowAtHome(ctx(), ntuc, true)
    view(ntuc)
    const box = (await screen.findAllByLabelText(/at home quantity/i))[0]
    await new Promise((r) => setTimeout(r, 50)) // let the first paint settle
    fireEvent.focus(box)
    fireEvent.change(box, { target: { value: '3 bags' } })
    await db.meta.put({ key: 'members:h1', value: [{ id: 'u1', name: 'Sam' }, { id: 'u2', name: 'Dad' }, { id: 'u3', name: 'Mum' }] })
    await new Promise((r) => setTimeout(r, 100))
    const same = (await screen.findAllByLabelText(/at home quantity/i))[0]
    expect(same).toBe(box) // the box was not thrown away and rebuilt
    expect((same as HTMLInputElement).value).toBe('3 bags')
    fireEvent.blur(same)
    await waitFor(async () => expect((await db.items.get(apples))!.at_home).toBe('3 bags'))
  })
})

describe('feedback when a box is saved', () => {
  it('shows "Saved" for a moment after a quantity is saved', async () => {
    const { ntuc, apples } = await setup()
    await addEntry(ctx(), { itemId: apples, placeId: ntuc, shopId: null, quantity: '' })
    view(ntuc)
    const box = await screen.findByLabelText('Quantity for Apples')
    fireEvent.change(box, { target: { value: '6' } }); fireEvent.blur(box)
    expect(await screen.findByText('Saved')).toBeTruthy()
  })
})

describe('an item linked under two shops of one place', () => {
  it('shows as added under both headings once added under one, and never makes a second entry', async () => {
    const place = await addPlace(ctx(), 'Singapore')
    const s1 = await addShop(ctx(), place, 'Avighna', ''); const s2 = await addShop(ctx(), place, 'NTUC', '')
    await addItem(ctx(), { name: 'Milk', categoryId: null, note: '', sources: [{ placeId: place, shopId: s1 }, { placeId: place, shopId: s2 }] })
    view(place)
    const rows = await screen.findAllByRole('button', { name: /^Milk/ })
    expect(rows).toHaveLength(2)
    fireEvent.click(rows[0])
    await waitFor(() => expect(screen.getAllByRole('button', { name: /^Milk/ }).map((b) => b.getAttribute('aria-pressed'))).toEqual(['true', 'true']))
    expect((await db.entries.toArray()).filter((e) => e.status === 'to_buy')).toHaveLength(1)
  })
})

describe('an item shown under two shops', () => {
  it('puts the cursor in the quantity box of the copy that was tapped', async () => {
    const place = await addPlace(ctx(), 'Singapore')
    const s1 = await addShop(ctx(), place, 'Avighna', ''); const s2 = await addShop(ctx(), place, 'NTUC', '')
    await addItem(ctx(), { name: 'Milk', categoryId: null, note: '', sources: [{ placeId: place, shopId: s1 }, { placeId: place, shopId: s2 }] })
    view(place)
    const rows = await screen.findAllByRole('button', { name: /^Milk/ })
    fireEvent.click(rows[0])
    const boxes = await screen.findAllByLabelText('Quantity for Milk')
    await waitFor(() => expect(document.activeElement).toBe(boxes[0]))
  })
})

describe('Undo after taking an item off', () => {
  it('shows a Removed strip with Undo that puts it back with its quantity', async () => {
    const place = await addPlace(ctx(), 'NTUC')
    const item = await addItem(ctx(), { name: 'Paneer', categoryId: null, note: '', sources: [{ placeId: place, shopId: null }] })
    await addEntry(ctx(), { itemId: item, placeId: place, shopId: null, quantity: '1 block' })
    view(place)
    fireEvent.click(await screen.findByRole('button', { name: /^Paneer/ }))
    const strip = await screen.findByRole('status', { name: 'Removed' })
    expect(strip.textContent).toMatch(/Removed Paneer/)
    await waitFor(async () => expect((await db.entries.toArray())[0].status).toBe('removed'))
    fireEvent.click(within(strip).getByRole('button', { name: 'Undo' }))
    await waitFor(async () => expect((await db.entries.toArray())[0]).toMatchObject({ status: 'to_buy', quantity: '1 block' }))
    expect(screen.queryByRole('status', { name: 'Removed' })).toBeNull()
  })

  it('goes away when the person does something else', async () => {
    const place = await addPlace(ctx(), 'NTUC')
    for (const n of ['Paneer', 'Rice']) {
      const item = await addItem(ctx(), { name: n, categoryId: null, note: '', sources: [{ placeId: place, shopId: null }] })
      if (n === 'Paneer') await addEntry(ctx(), { itemId: item, placeId: place, shopId: null, quantity: '' })
    }
    view(place)
    fireEvent.click(await screen.findByRole('button', { name: /^Paneer/ }))
    await screen.findByRole('status', { name: 'Removed' })
    fireEvent.click(await screen.findByRole('button', { name: /^Rice/ }))
    await waitFor(() => expect(screen.queryByRole('status', { name: 'Removed' })).toBeNull())
  })

  it('goes away by itself after a few seconds', async () => {
    const place = await addPlace(ctx(), 'NTUC')
    const item = await addItem(ctx(), { name: 'Paneer', categoryId: null, note: '', sources: [{ placeId: place, shopId: null }] })
    await addEntry(ctx(), { itemId: item, placeId: place, shopId: null, quantity: '' })
    view(place)
    fireEvent.click(await screen.findByRole('button', { name: /^Paneer/ }))
    await screen.findByRole('status', { name: 'Removed' })
    await waitFor(() => expect(screen.queryByRole('status', { name: 'Removed' })).toBeNull(), { timeout: 7000 })
  }, 10000)
})

