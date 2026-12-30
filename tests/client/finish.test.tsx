import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SessionContext, type Session } from '../../src/client/auth/session'
import { addEntry, finishShopping, tick } from '../../src/client/data/entries'
import { addItem, hideItem } from '../../src/client/data/items'
import { addPlace, addShop } from '../../src/client/data/places'
import { GroceryDb } from '../../src/client/db/db'
import { Finish } from '../../src/client/screens/Finish'
import { Recent } from '../../src/client/screens/Recent'

let db: GroceryDb
let n = 0
beforeEach(async () => {
  db = new GroceryDb(`fin-${++n}-${Math.random()}`)
  await db.meta.put({ key: 'members:h1', value: [{ id: 'u1', name: 'Sam' }, { id: 'u2', name: 'Dad' }] })
  vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('offline') }))
  location.hash = ''
})
afterEach(() => { vi.unstubAllGlobals(); document.body.innerHTML = '' })
const ctx = (userId = 'u1') => ({ db, householdId: 'h1', userId })
const session = (): Session => ({
  user: { id: 'u1', name: 'Sam' }, households: [{ id: 'h1', name: 'Our home' }], db,
  signOut: async () => {}, signedOut: () => {}, refresh: () => {}, activeHouseholdId: 'h1', setActiveHouseholdId: () => {},
})
const wrap = (ui: React.ReactElement) => render(<SessionContext.Provider value={session()}>{ui}</SessionContext.Provider>)

async function tenOnNtuc() {
  const place = await addPlace(ctx(), 'NTUC')
  const entries: string[] = []
  for (let i = 0; i < 10; i++) {
    const item = await addItem(ctx(), { name: `Item ${i}`, categoryId: null, note: '', sources: [{ placeId: place, shopId: null }] })
    entries.push(await addEntry(ctx(), { itemId: item, placeId: place, shopId: null, quantity: '' }))
  }
  return { place, entries }
}
const statusOf = async (id: string) => (await db.entries.get(id))!.status
const checkbox = (name: string) => screen.getByRole('checkbox', { name: new RegExp(name) }) as HTMLInputElement

describe('finishing a shop', () => {
  it('with 10 items on NTUC and 8 ticked, finishing leaves exactly the 2 unbought', async () => {
    const { place, entries } = await tenOnNtuc()
    for (const id of entries.slice(0, 8)) await tick(ctx(), id)
    wrap(<Finish placeId={place} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Clear 8 bought items' }))
    await waitFor(async () => expect((await db.entries.toArray()).filter((e) => e.status === 'cleared')).toHaveLength(8))
    expect(await statusOf(entries[8])).toBe('to_buy')
    expect(await statusOf(entries[9])).toBe('to_buy')
    expect((await db.entries.toArray()).filter((e) => e.status === 'in_basket')).toHaveLength(0)
    expect(location.hash).toBe(`#/place/${place}`)
  })

  it('preselects your own ticks, shows other people\'s separately with name and time, and does not clear them unless chosen', async () => {
    const { place, entries } = await tenOnNtuc()
    for (const id of entries.slice(0, 3)) await tick(ctx('u1'), id)
    for (const id of entries.slice(3, 5)) await tick(ctx('u2'), id)
    wrap(<Finish placeId={place} />)
    await screen.findByRole('button', { name: 'Clear 3 bought items' })
    expect(checkbox('Item 0').checked).toBe(true)
    expect(checkbox('Item 3').checked).toBe(false)
    await waitFor(() => expect(screen.getAllByText(/ticked by Dad, just now/i)).toHaveLength(2))
    fireEvent.click(screen.getByRole('button', { name: 'Clear 3 bought items' }))
    await waitFor(async () => expect(await statusOf(entries[0])).toBe('cleared'))
    expect(await statusOf(entries[3])).toBe('in_basket')
    expect(await statusOf(entries[4])).toBe('in_basket')
  })

  it('clears another person\'s tick when you choose it, and puts one of yours you deselect back on the list', async () => {
    const { place, entries } = await tenOnNtuc()
    await tick(ctx('u1'), entries[0]); await tick(ctx('u1'), entries[1]); await tick(ctx('u2'), entries[2])
    wrap(<Finish placeId={place} />)
    await screen.findByRole('button', { name: 'Clear 2 bought items' })
    fireEvent.click(checkbox('Item 1'))
    fireEvent.click(checkbox('Item 2'))
    fireEvent.click(await screen.findByRole('button', { name: 'Clear 2 bought items' }))
    await waitFor(async () => expect(await statusOf(entries[0])).toBe('cleared'))
    expect(await statusOf(entries[1])).toBe('to_buy')
    expect(await statusOf(entries[2])).toBe('cleared')
  })

  it('does not clear something ticked after the screen was opened and the choices were made', async () => {
    const { place, entries } = await tenOnNtuc()
    await tick(ctx('u1'), entries[0]); await tick(ctx('u1'), entries[1])
    wrap(<Finish placeId={place} />)
    await screen.findByRole('button', { name: 'Clear 2 bought items' })
    fireEvent.click(checkbox('Item 1')); fireEvent.click(checkbox('Item 1')) // look at the choices
    await tick(ctx('u2'), entries[5]); await tick(ctx('u1'), entries[6]) // two more arrive while this is open
    await screen.findByRole('checkbox', { name: /Item 6/ }) // wait until the late ticks are really on screen
    fireEvent.click(screen.getByRole('button', { name: /^Clear 2 bought items/ }))
    await waitFor(async () => expect(await statusOf(entries[0])).toBe('cleared'))
    expect(await statusOf(entries[5])).toBe('in_basket')
    expect(await statusOf(entries[6])).toBe('in_basket')
  })

  it('offers no per-item choices: everything not bought simply stays on the list', async () => {
    const { place, entries } = await tenOnNtuc()
    await tick(ctx(), entries[0])
    wrap(<Finish placeId={place} />)
    await screen.findByRole('button', { name: 'Clear 1 bought item' })
    expect(screen.queryByLabelText(/What to do with/)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Clear 1 bought item' }))
    await waitFor(async () => expect(await statusOf(entries[0])).toBe('cleared'))
    for (const id of entries.slice(1)) expect(await db.entries.get(id)).toMatchObject({ status: 'to_buy', place_id: place })
  })

  it('says so when nothing was ticked', async () => {
    const { place } = await tenOnNtuc()
    wrap(<Finish placeId={place} />)
    expect(await screen.findByText(/haven't ticked anything/i)).toBeTruthy()
  })
})

describe('recently bought', () => {
  const clearedAt = async (id: string, daysAgo: number, reason: 'finished' | 'auto', by = 'u1') =>
    db.entries.update(id, { status: 'cleared', cleared_at: Date.now() - daysAgo * 86_400_000, cleared_by: reason === 'auto' ? '' : by, clear_reason: reason })

  it('lists finished and automatically cleared entries from the last 60 days, newest first, and nothing older', async () => {
    const { place, entries } = await tenOnNtuc()
    await clearedAt(entries[0], 3, 'finished', 'u2'); await clearedAt(entries[1], 1, 'auto'); await clearedAt(entries[2], 61, 'finished')
    wrap(<Recent />)
    await screen.findByText('Item 1')
    const names = screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)
    expect(names).toEqual(['Item 1', 'Item 0'])
    expect(screen.queryByText('Item 2')).toBeNull()
    await waitFor(() => expect(screen.getByText(/NTUC · Dad/)).toBeTruthy())
    expect(screen.getByText(/cleared automatically/i)).toBeTruthy()
    expect(place).toBeTruthy()
  })

  it('puts an entry back on its list with the same place, shop, quantity and note', async () => {
    const place = await addPlace(ctx(), 'Malaysia')
    const giant = await addShop(ctx(), place, 'Giant', '')
    const item = await addItem(ctx(), { name: 'Soap', categoryId: null, note: '', sources: [{ placeId: place, shopId: giant }] })
    const e = await addEntry(ctx(), { itemId: item, placeId: place, shopId: giant, quantity: '3', note: 'blue one' })
    await tick(ctx(), e); await finishShopping(ctx(), { clear: [e], remove: [], move: [] })
    wrap(<Recent />)
    fireEvent.click(await screen.findByRole('button', { name: 'Put back on list' }))
    await waitFor(async () => expect((await db.entries.toArray()).filter((x) => x.status === 'to_buy')).toHaveLength(1))
    expect((await db.entries.toArray()).find((x) => x.status === 'to_buy')).toMatchObject({ item_id: item, place_id: place, shop_id: giant, quantity: '3', note: 'blue one' })
  })

  it('explains why when the item has been hidden since', async () => {
    const { entries } = await tenOnNtuc()
    await tick(ctx(), entries[0]); await finishShopping(ctx(), { clear: [entries[0]], remove: [], move: [] })
    await hideItem(ctx(), (await db.entries.get(entries[0]))!.item_id as string)
    wrap(<Recent />)
    fireEvent.click(await screen.findByRole('button', { name: 'Put back on list' }))
    expect((await screen.findByRole('alert')).textContent).toMatch(/hidden/i)
    expect(within(screen.getByRole('alert')).getByRole('button', { name: 'Dismiss' })).toBeTruthy()
  })
})

describe('finish header', () => {
  it('has a short Back button that returns to the list', async () => {
    const { place } = await tenOnNtuc()
    wrap(<Finish placeId={place} />)
    await screen.findByRole('heading', { name: 'Finish shopping' })
    await screen.findByText('NTUC')
    fireEvent.click(screen.getByRole('button', { name: /^← Back$/ }))
    await waitFor(() => expect(location.hash).toBe(`#/place/${place}`))
  })
})

describe('unticking on the finish screen', () => {
  it('keeps an item you un-select where it is, marked as staying on the list, and confirming puts it back', async () => {
    const { place, entries } = await tenOnNtuc()
    for (const id of entries.slice(0, 3)) await tick(ctx(), id)
    wrap(<Finish placeId={place} />)
    fireEvent.click(await screen.findByRole('checkbox', { name: /Item 2/ }))
    expect(checkbox('Item 2').checked).toBe(false)
    expect(await screen.findByText('Stays on the list')).toBeTruthy()
    expect(screen.getByText('Not bought (7)')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Clear 2 bought items' }))
    await waitFor(async () => expect((await db.entries.get(entries[2]))!.status).toBe('to_buy'))
    expect(await statusOf(entries[0])).toBe('cleared')
    expect((await db.ticks.toArray()).filter((t) => t.entry_id === entries[2] && t.unticked_at === null)).toHaveLength(0)
  })

  it('lets it be ticked again before confirming', async () => {
    const { place, entries } = await tenOnNtuc()
    await tick(ctx(), entries[0])
    wrap(<Finish placeId={place} />)
    fireEvent.click(await screen.findByRole('checkbox', { name: /Item 0/ }))
    expect(await screen.findByRole('button', { name: 'Put 1 back on the list' })).toBeTruthy()
    fireEvent.click(screen.getByRole('checkbox', { name: /Item 0/ }))
    expect(await screen.findByRole('button', { name: 'Clear 1 bought item' })).toBeTruthy()
    expect(screen.queryByText('Stays on the list')).toBeNull()
  })

  it('keeps other people\'s ticks in their own group when they are left out', async () => {
    const { place, entries } = await tenOnNtuc()
    await tick(ctx('u2'), entries[0])
    wrap(<Finish placeId={place} />)
    await screen.findByText(/Ticked by other people/)
    expect(screen.getByText('Not bought (9)')).toBeTruthy()
    expect(checkbox('Item 0').checked).toBe(false)
  })
})

describe('Recently bought feedback', () => {
  it('after Put back on list, the card says it is on the list and the button is off', async () => {
    const { entries } = await tenOnNtuc()
    await tick(ctx(), entries[0]); await finishShopping(ctx(), { clear: [entries[0]], remove: [], move: [] })
    wrap(<Recent />)
    fireEvent.click(await screen.findByRole('button', { name: 'Put back on list' }))
    const done = await screen.findByRole('button', { name: /On the list/ })
    expect((done as HTMLButtonElement).disabled).toBe(true)
  })
})

describe('late ticks and the button wording', () => {
  it('a tick of your own that arrives while the screen is open and nothing was touched is left alone', async () => {
    const { place, entries } = await tenOnNtuc()
    await tick(ctx('u1'), entries[0])
    wrap(<Finish placeId={place} />)
    await screen.findByRole('button', { name: 'Clear 1 bought item' })
    await tick(ctx('u1'), entries[1]) // ticked on the other phone meanwhile
    await screen.findByRole('checkbox', { name: /Item 1/ })
    fireEvent.click(screen.getByRole('button', { name: 'Clear 1 bought item' }))
    await waitFor(async () => expect(await statusOf(entries[0])).toBe('cleared'))
    expect(await statusOf(entries[1])).toBe('in_basket')
  })

  it('says Put N back on the list when you un-ticked everything of yours, and Done when there is nothing to do', async () => {
    const { place, entries } = await tenOnNtuc()
    await tick(ctx(), entries[0]); await tick(ctx(), entries[1])
    wrap(<Finish placeId={place} />)
    fireEvent.click(await screen.findByRole('checkbox', { name: /Item 0/ }))
    fireEvent.click(screen.getByRole('checkbox', { name: /Item 1/ }))
    expect(await screen.findByRole('button', { name: 'Put 2 back on the list' })).toBeTruthy()
  })

  it('says Done when nothing was ticked', async () => {
    const { place } = await tenOnNtuc()
    wrap(<Finish placeId={place} />)
    expect(await screen.findByRole('button', { name: 'Done' })).toBeTruthy()
  })
})

/** Two people ticked the same entry (which can only happen when two phones sync): u2 ticked it first, then `by`. */
async function tickAlsoBy(by: string, entryId: string, first: string) {
  await tick(ctx(first), entryId)
  const t = (await db.ticks.toArray()).find((x) => x.entry_id === entryId)!
  await db.ticks.add({ ...t, id: `${t.id}-also`, user_id: by, ticked_at: Number(t.ticked_at) + 5 })
}

describe('when someone else ticked the same entry too', () => {
  it('says so, and keeps it in the basket for them when you un-tick yours', async () => {
    const { place, entries } = await tenOnNtuc()
    await tickAlsoBy('u1', entries[0], 'u2')
    wrap(<Finish placeId={place} />)
    fireEvent.click(await screen.findByRole('checkbox', { name: /Item 0/ }))
    expect(await screen.findByText(/Stays in the basket: Dad also ticked it/)).toBeTruthy()
    expect(screen.queryByText('Stays on the list')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Done' }))
    await waitFor(async () => expect((await db.ticks.toArray()).filter((t) => t.entry_id === entries[0] && t.unticked_at === null).map((t) => t.user_id)).toEqual(['u2']))
    expect(await statusOf(entries[0])).toBe('in_basket')
  })
})

describe('Finish and the shop filter', () => {
  it('Back returns to the same shop view by replacing the screen, and says it covers every shop', async () => {
    const place = await addPlace(ctx(), 'Singapore'); const ntuc = await addShop(ctx(), place, 'NTUC', '')
    await addEntry(ctx(), { itemId: await addItem(ctx(), { name: 'Milk', categoryId: null, note: '', sources: [{ placeId: place, shopId: ntuc }] }), placeId: place, shopId: ntuc, quantity: '' })
    location.hash = `#/place/${place}/finish?shop=${ntuc}`
    wrap(<Finish placeId={place} />)
    expect(await screen.findByText(/Singapore · all shops/)).toBeTruthy()
    const before = history.length
    fireEvent.click(screen.getByRole('button', { name: /Back/ }))
    expect(location.hash).toBe(`#/place/${place}?shop=${ntuc}`)
    expect(history.length).toBe(before)
  })
  it('after confirming it returns the same way', async () => {
    const place = await addPlace(ctx(), 'Singapore'); const ntuc = await addShop(ctx(), place, 'NTUC', '')
    const e = await addEntry(ctx(), { itemId: await addItem(ctx(), { name: 'Milk', categoryId: null, note: '', sources: [{ placeId: place, shopId: ntuc }] }), placeId: place, shopId: ntuc, quantity: '' })
    await tick(ctx(), e)
    location.hash = `#/place/${place}/finish?shop=${ntuc}`
    wrap(<Finish placeId={place} />)
    fireEvent.click(await screen.findByRole('button', { name: /Clear 1 bought item/ }))
    await waitFor(() => expect(location.hash).toBe(`#/place/${place}?shop=${ntuc}`))
  })
  it('has no all-shops note for a place without shops', async () => {
    const { place } = await tenOnNtuc()
    wrap(<Finish placeId={place} />)
    await screen.findByRole('heading', { name: 'Finish shopping' })
    expect(screen.queryByText(/all shops/)).toBeNull()
  })
})

