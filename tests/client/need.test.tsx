import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SessionContext, type Session } from '../../src/client/auth/session'
import { addEntry } from '../../src/client/data/entries'
import { addItem } from '../../src/client/data/items'
import { addCategory, addPlace } from '../../src/client/data/places'
import { GroceryDb } from '../../src/client/db/db'
import { Need } from '../../src/client/screens/Need'

let db: GroceryDb
let n = 0
beforeEach(() => {
  db = new GroceryDb(`need-${++n}-${Math.random()}`)
  vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('offline') }))
  location.hash = ''
})
afterEach(() => { vi.unstubAllGlobals(); document.body.innerHTML = '' })
const ctx = () => ({ db, householdId: 'h1', userId: 'u1' })
const session = (): Session => ({
  user: { id: 'u1', name: 'Sam' }, households: [{ id: 'h1', name: 'Our home' }], db,
  signOut: async () => {}, signedOut: () => {}, refresh: () => {}, activeHouseholdId: 'h1', setActiveHouseholdId: () => {},
})
const view = (placeId?: string) => render(<SessionContext.Provider value={session()}><Need placeId={placeId} /></SessionContext.Provider>)

async function setup() {
  const ntuc = await addPlace(ctx(), 'NTUC'); const malaysia = await addPlace(ctx(), 'Malaysia'); const india = await addPlace(ctx(), 'India')
  const milk = await addItem(ctx(), { name: 'Milk powder', categoryId: null, note: '', sources: [{ placeId: ntuc, shopId: null }, { placeId: malaysia, shopId: null }] })
  const atta = await addItem(ctx(), { name: 'Atta flour', categoryId: null, note: '', sources: [{ placeId: india, shopId: null }] })
  const rice = await addItem(ctx(), { name: 'Rice', categoryId: null, note: '', sources: [{ placeId: ntuc, shopId: null }] })
  return { ntuc, malaysia, india, milk, atta, rice }
}
const search = (text: string) => fireEvent.change(screen.getByRole('searchbox', { name: /search/i }), { target: { value: text } })
const pressed = (name: string) => screen.getByRole('button', { name: new RegExp(`^${name}`) }).getAttribute('aria-pressed')

describe('searching', () => {
  it('finds items with typos ("mlik" finds Milk powder)', async () => {
    await setup()
    view()
    search('mlik')
    expect(await screen.findByRole('button', { name: /Milk powder/ })).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Atta flour/ })).toBeNull()
  })

  it('opened from a place, lists that place\'s items first and widens to every item on request', async () => {
    const { ntuc } = await setup()
    view(ntuc)
    expect(await screen.findByRole('button', { name: /Milk powder/ })).toBeTruthy()
    expect(screen.getByRole('button', { name: /^Rice/ })).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Atta flour/ })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'All items' }))
    expect(await screen.findByRole('button', { name: /Atta flour/ })).toBeTruthy()
  })

  it('says when an item is already on this list', async () => {
    const { ntuc, milk } = await setup()
    await addEntry(ctx(), { itemId: milk, placeId: ntuc, shopId: null, quantity: '1' })
    view(ntuc)
    expect((await screen.findByRole('button', { name: /Milk powder/ })).textContent).toMatch(/already on this list/i)
  })
})

describe('choosing places', () => {
  it('preselects the only place an item can be bought, but not when there are several', async () => {
    await setup()
    const first = view()
    search('atta')
    fireEvent.click(await screen.findByRole('button', { name: /Atta flour/ }))
    await screen.findByRole('button', { name: /^India/ })
    expect(pressed('India')).toBe('true')
    first.unmount()
    view()
    search('milk')
    fireEvent.click(await screen.findByRole('button', { name: /Milk powder/ }))
    await screen.findByRole('button', { name: /^NTUC/ })
    expect(pressed('NTUC')).toBe('false'); expect(pressed('Malaysia')).toBe('false')
  })

  it('adds an entry to each chosen place with its own quantity, and nothing else', async () => {
    const { ntuc, malaysia, milk } = await setup()
    view()
    search('milk')
    fireEvent.click(await screen.findByRole('button', { name: /Milk powder/ }))
    fireEvent.click(await screen.findByRole('button', { name: /^NTUC/ }))
    fireEvent.change(await screen.findByLabelText('Quantity for NTUC'), { target: { value: '2' } })
    fireEvent.click(screen.getByRole('button', { name: /^Malaysia/ }))
    fireEvent.change(await screen.findByLabelText('Quantity for Malaysia'), { target: { value: '1 big' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add to 2 lists' }))
    await waitFor(async () => expect(await db.entries.count()).toBe(2))
    const rows = await db.entries.toArray()
    expect(rows.map((e) => [e.item_id, e.place_id, e.quantity]).sort()).toEqual([[milk, ntuc, '2'], [milk, malaysia, '1 big']].sort())
    expect(await db.items.count()).toBe(3)
    expect(await db.sources.count()).toBe(4)
  })

  it('allows a blank quantity and goes to the list afterwards', async () => {
    const { ntuc, rice } = await setup()
    view(ntuc)
    fireEvent.click(await screen.findByRole('button', { name: /^Rice/ }))
    fireEvent.click(await screen.findByRole('button', { name: 'Add to list' }))
    await waitFor(async () => expect((await db.entries.toArray())[0]).toMatchObject({ item_id: rice, quantity: '' }))
    expect(location.hash).toBe(`#/place/${ntuc}`)
  })
})

describe('going back', () => {
  it('goes to the list it was opened from, or to Lists when opened from the home screen', async () => {
    const { ntuc } = await setup()
    const first = view(ntuc)
    fireEvent.click(await screen.findByRole('button', { name: /^← Back/ }))
    expect(location.hash).toBe(`#/place/${ntuc}`)
    first.unmount()
    view()
    fireEvent.click(await screen.findByRole('button', { name: /Lists/ }))
    expect(location.hash).toBe('#/')
  })
})

describe('duplicates', () => {
  it('offers to edit the entry already on the same list instead of adding a second', async () => {
    const { ntuc, milk } = await setup()
    await addEntry(ctx(), { itemId: milk, placeId: ntuc, shopId: null, quantity: '1' })
    view(ntuc)
    fireEvent.click(await screen.findByRole('button', { name: /Milk powder/ }))
    expect((await screen.findByText(/Saving will edit that entry/i))).toBeTruthy()
    fireEvent.change(await screen.findByLabelText('Quantity for NTUC'), { target: { value: '5' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add to list' }))
    await waitFor(async () => expect((await db.entries.toArray())[0].quantity).toBe('5'))
    expect(await db.entries.count()).toBe(1)
  })

  it('says when it is on another list and moves it here on request', async () => {
    const { ntuc, malaysia, milk } = await setup()
    const entry = await addEntry(ctx(), { itemId: milk, placeId: ntuc, shopId: null, quantity: '3' })
    view(malaysia)
    fireEvent.click(await screen.findByRole('button', { name: /Milk powder/ }))
    expect(await screen.findByText(/Already on NTUC list/i)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Move it to Malaysia' }))
    await waitFor(async () => expect((await db.entries.get(entry))!.place_id).toBe(malaysia))
    expect(await db.entries.count()).toBe(1)
  })
})

describe('creating a new item from the same screen', () => {
  it('creates the item, its place link and the entry together', async () => {
    const { ntuc } = await setup()
    const dairy = await addCategory(ctx(), 'Dairy')
    view(ntuc)
    search('Tofu')
    fireEvent.click(await screen.findByRole('button', { name: /Create "Tofu"/ }))
    await screen.findByRole('option', { name: 'Dairy' })
    fireEvent.change(screen.getByLabelText('Category (optional)'), { target: { value: dairy } })
    fireEvent.change(screen.getByLabelText('Quantity'), { target: { value: '2 blocks' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create and add to list' }))
    await waitFor(async () => expect(await db.entries.count()).toBe(1))
    const item = (await db.items.toArray()).find((i) => i.name === 'Tofu')!
    expect(item.category_id).toBe(dairy)
    expect((await db.entries.toArray())[0]).toMatchObject({ item_id: item.id, place_id: ntuc, quantity: '2 blocks' })
    expect((await db.sources.toArray()).some((s) => s.item_id === item.id && s.place_id === ntuc)).toBe(true)
    expect(location.hash).toBe(`#/place/${ntuc}`)
  })
})
