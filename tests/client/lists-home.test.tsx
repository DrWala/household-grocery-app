import { readFileSync } from 'node:fs'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SessionContext, type Session } from '../../src/client/auth/session'
import { addEntry, finishShopping, tick } from '../../src/client/data/entries'
import { addItem } from '../../src/client/data/items'
import { addPlace, addShop } from '../../src/client/data/places'
import { GroceryDb } from '../../src/client/db/db'
import { Lists } from '../../src/client/screens/Lists'

let db: GroceryDb
let n = 0
beforeEach(() => { db = new GroceryDb(`home-${++n}-${Math.random()}`); location.hash = '' })
afterEach(() => { document.body.innerHTML = '' })
const ctx = () => ({ db, householdId: 'h1', userId: 'u1' })
const session = (): Session => ({
  user: { id: 'u1', name: 'Sam' }, households: [{ id: 'h1', name: 'Our home' }], db,
  signOut: async () => {}, signedOut: () => {}, refresh: () => {}, activeHouseholdId: 'h1', setActiveHouseholdId: () => {},
})
const wrap = () => render(<SessionContext.Provider value={session()}><Lists /></SessionContext.Provider>)

describe('list card text size', () => {
  it('counts are normal text, not a giant headline', () => {
    const css = readFileSync('src/client/styles.css', 'utf8')
    const rule = css.match(/\.count\.block\s*\{[^}]*\}/)?.[0] ?? ''
    expect(Number(rule.match(/font-size:\s*(\d+)px/)?.[1] ?? 99)).toBeLessThanOrEqual(18)
  })
})

describe('Lists home', () => {
  it('shows what is left to buy and in the basket for each place, updating as things change', async () => {
    const ntuc = await addPlace(ctx(), 'NTUC'); await addPlace(ctx(), 'India')
    const ids: string[] = []
    for (const name of ['Milk', 'Bread', 'Eggs']) {
      const item = await addItem(ctx(), { name, categoryId: null, note: '', sources: [{ placeId: ntuc, shopId: null }] })
      ids.push(await addEntry(ctx(), { itemId: item, placeId: ntuc, shopId: null, quantity: '' }))
    }
    wrap()
    expect(await screen.findByText('3 to buy')).toBeTruthy()
    expect(screen.getByText('Nothing on this list')).toBeTruthy()
    await tick(ctx(), ids[0])
    expect(await screen.findByText('2 to buy · 1 in basket')).toBeTruthy()
    await finishShopping(ctx(), { clear: [ids[0]], remove: [], move: [] })
    expect(await screen.findByText('2 to buy')).toBeTruthy()
  })

  it('keeps the cards simple: name and what is left, without shop names or how many items exist', async () => {
    const ntuc = await addPlace(ctx(), 'NTUC')
    await addItem(ctx(), { name: 'Milk', categoryId: null, note: '', sources: [{ placeId: ntuc, shopId: null }] })
    wrap()
    await screen.findByRole('button', { name: /NTUC/ })
    expect(screen.queryByText(/can be bought here/i)).toBeNull()
    expect(screen.queryByText(/no separate shops/i)).toBeNull()
  })

  it('opens a place\'s list, offers "Plan shopping list" and Recently bought, and no longer says lists are coming', async () => {
    const ntuc = await addPlace(ctx(), 'NTUC')
    wrap()
    expect(screen.queryByText(/arrive in the next phase/i)).toBeNull()
    fireEvent.click(await screen.findByRole('button', { name: /NTUC/ }))
    expect(location.hash).toBe(`#/place/${ntuc}`)
    fireEvent.click(screen.getByRole('button', { name: 'Plan shopping list' }))
    expect(location.hash).toBe('#/need')
    fireEvent.click(screen.getByRole('button', { name: 'Recently bought' }))
    expect(location.hash).toBe('#/recent')
  })
})

describe('going straight into a shop', () => {
  async function singapore() {
    const sg = await addPlace(ctx(), 'Singapore'); const ntuc = await addShop(ctx(), sg, 'NTUC', ''); const avighna = await addShop(ctx(), sg, 'Avighna', ''); await addShop(ctx(), sg, 'Wet Market', '')
    const add = async (name: string, shop: string | null) => addEntry(ctx(), { itemId: await addItem(ctx(), { name, categoryId: null, note: '', sources: [{ placeId: sg, shopId: shop }] }), placeId: sg, shopId: shop, quantity: '' })
    await add('Milk', ntuc); await add('Eggs', ntuc); await add('Rice', avighna); await add('Soap', null)
    return { sg, ntuc, avighna }
  }
  it('shows a button with the count for each shop that has something waiting, and none for empty shops or places without shops', async () => {
    await singapore(); await addPlace(ctx(), 'India')
    wrap()
    expect(await screen.findByRole('button', { name: 'NTUC · 2' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Avighna · 1' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Wet Market/ })).toBeNull()
    expect(screen.getAllByRole('button', { name: /·/ }).filter((b) => /^(NTUC|Avighna|Wet|India)/.test(b.textContent ?? ''))).toHaveLength(2)
  })
  it('opens that place\'s list for that shop', async () => {
    const { sg, ntuc } = await singapore()
    wrap()
    fireEvent.click(await screen.findByRole('button', { name: 'NTUC · 2' }))
    expect(location.hash).toBe(`#/place/${sg}?shop=${ntuc}`)
  })
})

describe('which household', () => {
  const two = (active: string): Session => ({ ...session(), households: [{ id: 'h1', name: 'Our home' }, { id: 'h2', name: 'Weekend flat' }], activeHouseholdId: active })
  it('is named under the title for a person in more than one household, since the sync bar no longer says', async () => {
    render(<SessionContext.Provider value={two('h1')}><Lists /></SessionContext.Provider>)
    expect(await screen.findByText('Our home')).toBeTruthy()
  })
  it('is not shown for a person with only one', async () => {
    wrap()
    await screen.findByRole('heading', { name: 'Shopping lists' })
    expect(screen.queryByText('Our home')).toBeNull()
  })
})

describe('the Menu action sheet', () => {
  it('is closed at first, opens from the Menu button with Inventory and Settings, and Close shuts it', async () => {
    wrap()
    await screen.findByRole('heading', { name: 'Shopping lists' })
    expect(screen.queryByRole('navigation', { name: 'Menu' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Menu' }))
    const nav = await screen.findByRole('navigation', { name: 'Menu' })
    expect(nav.querySelectorAll('button').length).toBe(3) // Inventory, Settings, Cancel
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('navigation', { name: 'Menu' })).toBeNull())
  })
  it('goes to Inventory or Settings and closes itself', async () => {
    wrap()
    fireEvent.click(await screen.findByRole('button', { name: 'Menu' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Inventory' }))
    expect(location.hash).toBe('#/inventory')
    fireEvent.click(await screen.findByRole('button', { name: 'Menu' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Settings' }))
    expect(location.hash).toBe('#/settings')
  })
  it('closes with Escape', async () => {
    wrap()
    fireEvent.click(await screen.findByRole('button', { name: 'Menu' }))
    await screen.findByRole('navigation', { name: 'Menu' })
    fireEvent.keyDown(document, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('navigation', { name: 'Menu' })).toBeNull())
  })
  it('is the only way around: the app has no bottom tab bar any more', () => {
    expect(readFileSync('src/client/App.tsx', 'utf8')).not.toMatch(/className="tabs"/)
  })
})

