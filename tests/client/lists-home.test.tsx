import { readFileSync } from 'node:fs'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SessionContext, type Session } from '../../src/client/auth/session'
import { addEntry, finishShopping, tick } from '../../src/client/data/entries'
import { addItem } from '../../src/client/data/items'
import { addPlace } from '../../src/client/data/places'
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

  it('opens a place\'s list, offers "I need something" and Recently bought, and no longer says lists are coming', async () => {
    const ntuc = await addPlace(ctx(), 'NTUC')
    wrap()
    expect(screen.queryByText(/arrive in the next phase/i)).toBeNull()
    fireEvent.click(await screen.findByRole('button', { name: /NTUC/ }))
    expect(location.hash).toBe(`#/place/${ntuc}`)
    fireEvent.click(screen.getByRole('button', { name: 'I need something' }))
    expect(location.hash).toBe('#/need')
    fireEvent.click(screen.getByRole('button', { name: 'Recently bought' }))
    expect(location.hash).toBe('#/recent')
  })
})
