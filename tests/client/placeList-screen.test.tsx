import { readFileSync } from 'node:fs'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SessionContext, type Session } from '../../src/client/auth/session'
import { useWakeLock } from '../../src/client/components/WakeLock'
import { addEntry, tick } from '../../src/client/data/entries'
import { addItem } from '../../src/client/data/items'
import { addCategory, addPlace, addShop } from '../../src/client/data/places'
import { GroceryDb } from '../../src/client/db/db'
import { PlaceList } from '../../src/client/screens/PlaceList'

let db: GroceryDb
let n = 0
beforeEach(async () => {
  db = new GroceryDb(`pls-${++n}-${Math.random()}`)
  await db.meta.put({ key: 'members:h1', value: [{ id: 'u1', name: 'Sam' }, { id: 'u2', name: 'Dad' }] })
  vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('offline') }))
})
afterEach(() => { vi.unstubAllGlobals(); document.body.innerHTML = '' })
const ctx = (userId = 'u1') => ({ db, householdId: 'h1', userId })
const session = (): Session => ({
  user: { id: 'u1', name: 'Sam' }, households: [{ id: 'h1', name: 'Our home' }], db,
  signOut: async () => {}, signedOut: () => {}, refresh: () => {}, activeHouseholdId: 'h1', setActiveHouseholdId: () => {},
})
const view = (placeId: string) => render(<SessionContext.Provider value={session()}><PlaceList placeId={placeId} /></SessionContext.Provider>)

async function listOf(names: string[], opts: { category?: string | null; shop?: string | null } = {}) {
  const place = await addPlace(ctx(), 'NTUC')
  const entries: string[] = []
  for (const name of names) {
    const item = await addItem(ctx(), { name, categoryId: opts.category ?? null, note: '', sources: [{ placeId: place, shopId: opts.shop ?? null }] })
    entries.push(await addEntry(ctx(), { itemId: item, placeId: place, shopId: opts.shop ?? null, quantity: name === 'Milk' ? '2 packs' : '' }))
  }
  return { place, entries }
}
const rowNames = () => screen.queryAllByRole('button', { name: /^(Milk|Bread|Cheese|Eggs)/ }).map((b) => b.textContent!.match(/^(Milk|Bread|Cheese|Eggs)/)![0])

describe('ticking', () => {
  it('moves an entry to the basket with the ticker\'s name, and tapping it again puts it back', async () => {
    const { place } = await listOf(['Milk', 'Bread'])
    view(place)
    fireEvent.click(await screen.findByRole('button', { name: /^Milk/ }))
    await screen.findByText(/ticked by Sam/i)
    expect(screen.getByRole('heading', { name: /in the basket/i })).toBeTruthy()
    expect(screen.getByText(/1 of 2/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /^Milk/ }))
    await waitFor(() => expect(screen.queryByText(/ticked by/i)).toBeNull())
    expect(screen.getByText(/0 of 2/)).toBeTruthy()
  })

  it('shows another person\'s tick with their name, and "Someone" when the name is not known', async () => {
    const { place, entries } = await listOf(['Milk', 'Bread'])
    await tick(ctx('u2'), entries[0]); await tick(ctx('u9'), entries[1])
    view(place)
    await screen.findByText(/ticked by Dad/i)
    expect(screen.getByText(/ticked by Someone/i)).toBeTruthy()
  })

  it('works with the network down and reads nothing from it for the list itself', async () => {
    const { place } = await listOf(['Milk'])
    view(place)
    fireEvent.click(await screen.findByRole('button', { name: /^Milk/ }))
    await screen.findByText(/ticked by Sam/i)
  })

  it('the tick target is at least 48px high', () => {
    const css = readFileSync('src/client/styles.css', 'utf8')
    const rule = css.match(/\.tick\s*\{[^}]*\}/)![0]
    expect(Number(rule.match(/min-height:\s*(\d+)px/)![1])).toBeGreaterThanOrEqual(48)
  })
})

describe('headings (spec 3.4.1)', () => {
  it('shows no shop heading for a place with no shops and no category heading for a single category', async () => {
    const dairy = await addCategory(ctx(), 'Dairy')
    const { place } = await listOf(['Milk', 'Cheese'], { category: dairy })
    view(place)
    await screen.findByRole('button', { name: /^Milk/ })
    expect(screen.queryByRole('heading', { name: 'Any shop' })).toBeNull()
    expect(screen.queryByRole('heading', { name: 'Dairy' })).toBeNull()
  })

  it('shows shop headings with their notes, and category headings when a shop has several', async () => {
    const place = await addPlace(ctx(), 'Malaysia')
    const giant = await addShop(ctx(), place, 'Giant', 'closes at 10')
    const dairy = await addCategory(ctx(), 'Dairy'); const veg = await addCategory(ctx(), 'Veg')
    for (const [name, cat] of [['Milk', dairy], ['Kale', veg]] as const) {
      const item = await addItem(ctx(), { name, categoryId: cat, note: '', sources: [{ placeId: place, shopId: giant }] })
      await addEntry(ctx(), { itemId: item, placeId: place, shopId: giant, quantity: '' })
    }
    view(place)
    expect((await screen.findByRole('heading', { name: /Giant/ })).textContent).toContain('closes at 10')
    expect(screen.getByRole('heading', { name: 'Dairy' })).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Veg' })).toBeTruthy()
  })
})

describe('reordering', () => {
  it('Move down in the details sheet changes the order and it stays that way after the screen is reopened', async () => {
    const { place } = await listOf(['Milk', 'Bread', 'Cheese'])
    const first = view(place)
    await screen.findByRole('button', { name: /^Milk/ })
    expect(rowNames()).toEqual(['Milk', 'Bread', 'Cheese'])
    fireEvent.click(screen.getByRole('button', { name: 'Details for Milk' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Move down' }))
    await waitFor(() => expect(rowNames()).toEqual(['Bread', 'Milk', 'Cheese']))
    first.unmount()
    view(place)
    await screen.findByRole('button', { name: /^Milk/ })
    expect(rowNames()).toEqual(['Bread', 'Milk', 'Cheese'])
  })

  it('shows drag handles on entries, categories and shops that have something to swap with, and no arrows', async () => {
    const dairy = await addCategory(ctx(), 'Dairy'); const veg = await addCategory(ctx(), 'Veg')
    const place = await addPlace(ctx(), 'NTUC')
    for (const [name, cat] of [['Milk', dairy], ['Kale', veg]] as const) {
      const item = await addItem(ctx(), { name, categoryId: cat, note: '', sources: [{ placeId: place, shopId: null }] })
      await addEntry(ctx(), { itemId: item, placeId: place, shopId: null, quantity: '' })
    }
    view(place)
    await screen.findByRole('button', { name: /^Milk/ })
    expect(screen.getByRole('button', { name: 'Drag to reorder Dairy' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Drag to reorder Veg' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: /^Move .* (up|down)$/ })).toBeNull()
    // each category holds one entry, so an entry has nothing to swap with
    expect(screen.queryByRole('button', { name: 'Drag to reorder Milk' })).toBeNull()
  })

  it('hides every handle when there is nothing to swap with', async () => {
    const place = await addPlace(ctx(), 'Malaysia')
    const giant = await addShop(ctx(), place, 'Giant', '')
    const item = await addItem(ctx(), { name: 'Milk', categoryId: null, note: '', sources: [{ placeId: place, shopId: giant }] })
    await addEntry(ctx(), { itemId: item, placeId: place, shopId: giant, quantity: '' })
    view(place)
    await screen.findByRole('button', { name: /^Milk/ })
    expect(screen.queryAllByRole('button', { name: /^Drag to reorder/ })).toHaveLength(0)
  })

  it('keeps the handle\'s space when there is no handle, so rows do not jump sideways between one item and two', async () => {
    const place = await addPlace(ctx(), 'Malaysia')
    const giant = await addShop(ctx(), place, 'Giant', '')
    const item = await addItem(ctx(), { name: 'Milk', categoryId: null, note: '', sources: [{ placeId: place, shopId: giant }] })
    await addEntry(ctx(), { itemId: item, placeId: place, shopId: giant, quantity: '' })
    view(place)
    const row = (await screen.findByRole('button', { name: /^Milk/ })).closest('.entry') as HTMLElement
    expect(row.querySelector('.handle-spacer')).not.toBeNull()
    expect(screen.queryAllByRole('button', { name: /^Drag to reorder/ })).toHaveLength(0)
    const css = readFileSync('src/client/styles.css', 'utf8')
    const width = (sel: string) => css.match(new RegExp(`\\${sel}\\s*\\{[^}]*width:\\s*(\\d+)px`))?.[1]
    expect(width('.handle-spacer')).toBe(width('.handle'))
  })

  it('two entries under one heading can be dragged, so both get handles', async () => {
    const place = await addPlace(ctx(), 'NTUC')
    for (const name of ['Milk', 'Eggs']) {
      const item = await addItem(ctx(), { name, categoryId: null, note: '', sources: [{ placeId: place, shopId: null }] })
      await addEntry(ctx(), { itemId: item, placeId: place, shopId: null, quantity: '' })
    }
    view(place)
    expect(await screen.findByRole('button', { name: 'Drag to reorder Milk' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Drag to reorder Eggs' })).toBeTruthy()
  })
})

describe('leaving the list', () => {
  it('"Lists" at the top goes to the Lists home, not back through whatever was open before', async () => {
    const { place } = await listOf(['Milk'])
    location.hash = `#/need/${place}`; location.hash = `#/place/${place}`
    view(place)
    fireEvent.click(await screen.findByRole('button', { name: /Lists/ }))
    expect(location.hash).toBe('#/')
  })

  it('small buttons are at least 48px high', () => {
    const css = readFileSync('src/client/styles.css', 'utf8')
    const rule = css.match(/\.btn\.small\s*\{[^}]*\}/g)!.join(' ')
    expect(Number(rule.match(/min-height:\s*(\d+)px/)![1])).toBeGreaterThanOrEqual(48)
  })
})

describe('entry details', () => {
  it('edits quantity and note, sending only what changed, and can remove the entry', async () => {
    const { place } = await listOf(['Milk'])
    view(place)
    fireEvent.click(await screen.findByRole('button', { name: 'Details for Milk' }))
    const sheet = await screen.findByRole('dialog')
    fireEvent.change(within(sheet).getByLabelText('Quantity'), { target: { value: '3 packs' } })
    fireEvent.click(within(sheet).getByRole('button', { name: 'Save' }))
    await waitFor(async () => expect((await db.entries.toArray())[0].quantity).toBe('3 packs'))
    fireEvent.click(screen.getByRole('button', { name: 'Details for Milk' }))
    fireEvent.click(await screen.findByRole('button', { name: /remove from list/i }))
    await waitFor(async () => expect((await db.entries.toArray())[0].status).toBe('removed'))
    expect(screen.queryByRole('button', { name: /^Milk/ })).toBeNull()
  })

  it('moves an entry to another list', async () => {
    const { place } = await listOf(['Milk'])
    const other = await addPlace(ctx(), 'India')
    view(place)
    fireEvent.click(await screen.findByRole('button', { name: 'Details for Milk' }))
    fireEvent.change(await screen.findByLabelText(/move to another list/i), { target: { value: other } })
    await waitFor(async () => expect((await db.entries.toArray())[0].place_id).toBe(other))
  })
})

describe('keeping the screen awake', () => {
  function Probe() { useWakeLock(); return null }

  it('asks for a screen wake lock while open and releases it on leaving', async () => {
    const release = vi.fn(async () => {})
    const request = vi.fn(async () => ({ release }))
    vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { wakeLock: { request } }))
    const { unmount } = render(<Probe />)
    await waitFor(() => expect(request).toHaveBeenCalledWith('screen'))
    unmount()
    await waitFor(() => expect(release).toHaveBeenCalled())
  })

  it('does nothing, and does not throw, when the phone has no wake lock', () => {
    expect(() => render(<Probe />).unmount()).not.toThrow()
  })

  it('does not throw when the request is refused', async () => {
    const request = vi.fn(async () => { throw new DOMException('no', 'NotAllowedError') })
    vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { wakeLock: { request } }))
    expect(() => render(<Probe />).unmount()).not.toThrow()
    await waitFor(() => expect(request).toHaveBeenCalled())
  })
})

describe('the entry Edit sheet', () => {
  it('keeps a typed quantity when the entry is moved to another list', async () => {
    const { place } = await listOf(['Milk'])
    const malaysia = await addPlace(ctx(), 'Malaysia')
    view(place)
    fireEvent.click(await screen.findByRole('button', { name: 'Details for Milk' }))
    const sheet = await screen.findByRole('dialog', { name: 'Milk' })
    fireEvent.change(within(sheet).getByLabelText('Quantity'), { target: { value: '5 packs' } })
    fireEvent.change(within(sheet).getByLabelText('Move to another list'), { target: { value: malaysia } })
    await waitFor(async () => expect((await db.entries.toArray()).find((e) => e.place_id === malaysia)?.quantity).toBe('5 packs'))
  })

  it('keeps a typed quantity when the entry is moved to another shop', async () => {
    const place = await addPlace(ctx(), 'Malaysia')
    const giant = await addShop(ctx(), place, 'Giant', ''); const lotus = await addShop(ctx(), place, 'Lotus', '')
    const item = await addItem(ctx(), { name: 'Milk', categoryId: null, note: '', sources: [{ placeId: place, shopId: giant }, { placeId: place, shopId: lotus }] })
    await addEntry(ctx(), { itemId: item, placeId: place, shopId: giant, quantity: '' })
    view(place)
    fireEvent.click(await screen.findByRole('button', { name: 'Details for Milk' }))
    const sheet = await screen.findByRole('dialog', { name: 'Milk' })
    fireEvent.change(within(sheet).getByLabelText('Quantity'), { target: { value: '3 tubs' } })
    fireEvent.change(within(sheet).getByLabelText('Move to another shop'), { target: { value: lotus } })
    await waitFor(async () => expect((await db.entries.toArray())[0]).toMatchObject({ shop_id: lotus, quantity: '3 tubs' }))
  })

  it('has Save pinned in the actions area at the bottom', async () => {
    const { place } = await listOf(['Milk'])
    view(place)
    fireEvent.click(await screen.findByRole('button', { name: 'Details for Milk' }))
    const sheet = await screen.findByRole('dialog', { name: 'Milk' })
    const actions = sheet.querySelector('.sheet-actions') as HTMLElement
    expect(within(actions).getByRole('button', { name: /^save$/i })).toBeTruthy()
    expect(sheet.lastElementChild).toBe(actions)
  })
})

describe('the Finish shopping button', () => {
  it('is a plain button while nothing is ticked and the main one once something is', async () => {
    const { place, entries } = await listOf(['Milk', 'Bread'])
    view(place)
    const btn = await screen.findByRole('button', { name: 'Finish shopping' })
    expect(btn.classList.contains('primary')).toBe(false)
    await tick(ctx(), entries[0])
    await waitFor(() => expect(screen.getByRole('button', { name: 'Finish shopping' }).classList.contains('primary')).toBe(true))
  })
})

describe('the Finish shopping button position', () => {
  it('is pinned in the bottom bar, so it stays in reach on a long list; "I need something" stays at the top', async () => {
    const { place } = await listOf(['Milk'])
    view(place)
    const finish = await screen.findByRole('button', { name: 'Finish shopping' })
    expect(finish.closest('.bar')).not.toBeNull()
    expect(screen.getByRole('button', { name: 'I need something' }).closest('.bar')).toBeNull()
  })
})

describe('a list opened for one shop', () => {
  async function two() {
    const place = await addPlace(ctx(), 'Singapore'); const ntuc = await addShop(ctx(), place, 'NTUC', ''); const avighna = await addShop(ctx(), place, 'Avighna', '')
    const add = async (name: string, shop: string) => addEntry(ctx(), { itemId: await addItem(ctx(), { name, categoryId: null, note: '', sources: [{ placeId: place, shopId: shop }] }), placeId: place, shopId: shop, quantity: '' })
    const milk = await add('Milk', ntuc); await add('Bread', ntuc); await add('Eggs', avighna)
    return { place, ntuc, avighna, milk }
  }
  const shopBox = async () => {
    const box = (await screen.findByRole('combobox', { name: 'Shop' })) as HTMLSelectElement
    await waitFor(() => expect(box.options.length).toBeGreaterThan(1))
    return box
  }
  const choose = (box: HTMLElement, name: string) => fireEvent.change(box, { target: { value: within(box).getByRole('option', { name }).getAttribute('value') } })
  const shown = (box: HTMLElement) => (box as HTMLSelectElement).selectedOptions[0]?.textContent

  it('opens showing only that shop and counts only its things', async () => {
    const { place, ntuc, milk } = await two()
    location.hash = `#/place/${place}?shop=${ntuc}`
    await tick(ctx(), milk)
    view(place)
    expect(await screen.findByRole('button', { name: /^Milk/ })).toBeTruthy()
    expect(screen.queryByRole('button', { name: /^Eggs/ })).toBeNull()
    expect(screen.getByText('1 of 2 done')).toBeTruthy()
    expect(shown(await shopBox())).toBe('NTUC')
  })
  it('the Shop picker moves between all shops and any one shop, and keeps the address in step', async () => {
    const { place, avighna } = await two()
    view(place)
    expect(shown(await shopBox())).toBe('All shops')
    expect(await screen.findByRole('button', { name: /^Eggs/ })).toBeTruthy()
    choose(await shopBox(), 'NTUC')
    await waitFor(() => expect(screen.queryByRole('button', { name: /^Eggs/ })).toBeNull())
    expect(screen.getByRole('button', { name: /^Milk/ })).toBeTruthy()
    choose(await shopBox(), 'Avighna')
    expect(await screen.findByRole('button', { name: /^Eggs/ })).toBeTruthy()
    expect(screen.queryByRole('button', { name: /^Milk/ })).toBeNull()
    expect(location.hash).toBe(`#/place/${place}?shop=${avighna}`)
    choose(await shopBox(), 'All shops')
    expect(await screen.findByRole('button', { name: /^Milk/ })).toBeTruthy()
    expect(location.hash).toBe(`#/place/${place}`)
  })
  it('in a single-shop view, Any-shop entries sit with that shop, with no separate heading and no drag handles; All shops brings the headings and handles back', async () => {
    const { place, ntuc } = await two()
    await addEntry(ctx(), { itemId: await addItem(ctx(), { name: 'Sugar', categoryId: null, note: '', sources: [{ placeId: place, shopId: null }] }), placeId: place, shopId: null, quantity: '' })
    location.hash = `#/place/${place}?shop=${ntuc}`
    view(place)
    expect(await screen.findByRole('button', { name: /^Sugar/ })).toBeTruthy()
    expect(screen.getByRole('button', { name: /^Milk/ })).toBeTruthy()
    expect(screen.queryByRole('button', { name: /^Eggs/ })).toBeNull()
    expect(screen.queryByRole('heading', { name: 'Any shop' })).toBeNull()
    expect(screen.getByText('0 of 3 done')).toBeTruthy()
    expect(screen.queryAllByRole('button', { name: /^Drag to reorder/ })).toHaveLength(0)
    choose(await shopBox(), 'All shops')
    expect(await screen.findByRole('heading', { name: 'Any shop' })).toBeTruthy()
    expect(screen.queryAllByRole('button', { name: /^Drag to reorder/ }).length).toBeGreaterThan(0)
  })
  it('Finish shopping carries the shop with it', async () => {
    const { place, ntuc } = await two()
    location.hash = `#/place/${place}?shop=${ntuc}`
    view(place)
    fireEvent.click(await screen.findByRole('button', { name: 'Finish shopping' }))
    expect(location.hash).toBe(`#/place/${place}/finish?shop=${ntuc}`)
  })
  it('Back to Lists replaces the screen instead of adding history', async () => {
    const { place } = await two()
    view(place)
    await screen.findByRole('button', { name: /^Milk/ })
    const before = history.length
    fireEvent.click(screen.getByRole('button', { name: /^← Lists$/ }))
    expect(location.hash).toBe('#/')
    expect(history.length).toBe(before)
  })
  it('has no Shop picker for a place without shops', async () => {
    const { place } = await listOf(['Milk'])
    view(place)
    await screen.findByRole('button', { name: /^Milk/ })
    expect(screen.queryByRole('combobox', { name: 'Shop' })).toBeNull()
  })
  it('"I need something" carries the shop with it', async () => {
    const { place, ntuc } = await two()
    location.hash = `#/place/${place}?shop=${ntuc}`
    view(place)
    fireEvent.click(await screen.findByRole('button', { name: 'I need something' }))
    expect(location.hash).toBe(`#/need/${place}?shop=${ntuc}`)
  })
})

describe('tapping outside a sheet', () => {
  it('does not throw away what was typed in the entry sheet', async () => {
    const { place } = await listOf(['Milk'])
    view(place)
    fireEvent.click(await screen.findByRole('button', { name: 'Details for Milk' }))
    const sheet = await screen.findByRole('dialog', { name: 'Milk' })
    fireEvent.change(within(sheet).getByLabelText('Quantity'), { target: { value: '3 kg' } })
    fireEvent.click(document.querySelector('.scrim') as HTMLElement)
    expect(screen.queryByRole('dialog', { name: 'Milk' })).not.toBeNull()
    fireEvent.click(within(sheet).getByRole('button', { name: 'Close' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Milk' })).toBeNull())
  })

  it('still closes when nothing was typed', async () => {
    const { place } = await listOf(['Milk'])
    view(place)
    fireEvent.click(await screen.findByRole('button', { name: 'Details for Milk' }))
    await screen.findByRole('dialog', { name: 'Milk' })
    fireEvent.click(document.querySelector('.scrim') as HTMLElement)
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Milk' })).toBeNull())
  })
})

describe('Remove from list', () => {
  it('shows an Undo strip that puts the entry back with its quantity', async () => {
    const { place } = await listOf(['Milk'])
    view(place)
    fireEvent.click(await screen.findByRole('button', { name: 'Details for Milk' }))
    const sheet = await screen.findByRole('dialog', { name: 'Milk' })
    fireEvent.click(within(sheet).getByRole('button', { name: 'Remove from list' }))
    const strip = await screen.findByRole('status', { name: 'Removed' })
    expect(strip.textContent).toMatch(/Removed Milk/)
    await waitFor(async () => expect((await db.entries.toArray())[0].status).toBe('removed'))
    fireEvent.click(within(strip).getByRole('button', { name: 'Undo' }))
    await waitFor(async () => expect((await db.entries.toArray())[0]).toMatchObject({ status: 'to_buy', quantity: '2 packs' }))
  })
})

describe('the drag handle is slim', () => {
  const css = readFileSync('src/client/styles.css', 'utf8')
  const width = (sel: string) => Number(css.match(new RegExp(`${sel}\\s*\\{[^}]*width:\\s*(\\d+)px`))?.[1] ?? 99)
  it('takes under 8% of a 375px screen, and a hidden handle leaves exactly the same space so rows line up', () => {
    expect(width('\\.handle')).toBeLessThanOrEqual(28)
    expect(width('\\.handle-spacer')).toBe(width('\\.handle'))
  })
  it('is still a full-row-height target', () => {
    expect(css.match(/\.handle\s*\{[^}]*\}/)?.[0]).toMatch(/min-height:\s*4[8-9]px|min-height:\s*[5-9]\d px|align-self:\s*stretch/)
  })
})

describe('touch targets and the corner dot', () => {
  const css = readFileSync('src/client/styles.css', 'utf8')
  it('shop shortcut buttons and the All items label are at least 44px tall', () => {
    expect(css.match(/\.shop-chips \.chip\s*\{[^}]*\}/)?.[0]).toMatch(/min-height:\s*44px/)
    expect(css.match(/\.all-items\s*\{[^}]*\}/)?.[0]).toMatch(/min-height:\s*44px/)
  })
  it('the page header leaves room for the sync dot, so a button at the top right is never covered', () => {
    expect(css.match(/\.top\s*\{[^}]*\}/)?.[0]).toMatch(/padding-right:\s*(2[8-9]|[3-9]\d)px/)
  })
  it('the Undo strip has a place above the Finish bar', () => {
    expect(css.match(/\.undo\.above-bar\s*\{[^}]*\}/)?.[0]).toMatch(/bottom:\s*calc\((1[3-9]\d|[2-9]\d\d)px/)
  })
})

describe('the swipe Remove button stays out of the way', () => {
  const css = readFileSync('src/client/styles.css', 'utf8')
  it('is hidden until a swipe, so it can never cover the Edit button', () => {
    expect(css).toMatch(/\.swipe:not\(\.moving\)\s+\.swipe-remove\s*\{[^}]*visibility:\s*hidden/)
  })
  it('keeps the row above the button and never makes the page scroll sideways', () => {
    expect(css).toMatch(/\.swipe-body\s*\{[^}]*position:\s*relative/)
    expect(css.match(/\.swipe-body\s*\{[^}]*\}/)?.[0]).not.toMatch(/z-index/) // a z-index here would paint list rows over the fixed tab bar and Finish bar
    expect(css).toMatch(/\.swipe\s*\{[^}]*overflow-x:\s*clip/)
  })
})

describe('swiping an entry to remove it', () => {
  const swipe = (el: HTMLElement, dx: number, dy = 0) => {
    fireEvent.touchStart(el, { touches: [{ clientX: 300, clientY: 100 }] })
    fireEvent.touchMove(el, { touches: [{ clientX: 300 + dx, clientY: 100 + dy }] })
    fireEvent.touchEnd(el, { changedTouches: [{ clientX: 300 + dx, clientY: 100 + dy }] })
  }
  const removeBtn = (name: string) => screen.queryByRole('button', { name: `Remove ${name} from list` })

  it('shows nothing extra until swiped; a swipe left reveals Remove, and tapping it removes with Undo', async () => {
    const { place } = await listOf(['Milk', 'Bread'])
    view(place)
    const milk = await screen.findByRole('button', { name: /^Milk/ })
    expect(removeBtn('Milk')).toBeNull()
    swipe(milk, -120)
    fireEvent.click(await screen.findByRole('button', { name: 'Remove Milk from list' }))
    const strip = await screen.findByRole('status', { name: 'Removed' })
    expect(strip.textContent).toMatch(/Removed Milk/)
    await waitFor(async () => expect((await db.entries.toArray()).find((e) => e.status === 'removed')).toBeTruthy())
    fireEvent.click(within(strip).getByRole('button', { name: 'Undo' }))
    await waitFor(async () => expect((await db.entries.toArray()).filter((e) => e.status === 'to_buy')).toHaveLength(2))
  })
  it('ignores a short swipe and an up-and-down scroll, and a plain tap still ticks', async () => {
    const { place } = await listOf(['Milk'])
    view(place)
    const milk = await screen.findByRole('button', { name: /^Milk/ })
    swipe(milk, -20)
    swipe(milk, -120, 200) // mostly vertical: the person is scrolling
    expect(removeBtn('Milk')).toBeNull()
    fireEvent.click(milk)
    await screen.findByText(/ticked by Sam/i)
  })
  it('only clips the row while swiping, so dragging to reorder is never cut off', async () => {
    const { place } = await listOf(['Milk'])
    view(place)
    const milk = await screen.findByRole('button', { name: /^Milk/ })
    const wrap = milk.closest('.swipe') as HTMLElement
    expect(wrap.classList.contains('moving')).toBe(false)
    swipe(milk, -120)
    await waitFor(() => expect(wrap.classList.contains('moving')).toBe(true))
  })
  it('while open, the first tap on the row only closes it, and does not tick', async () => {
    const { place } = await listOf(['Milk'])
    view(place)
    const milk = await screen.findByRole('button', { name: /^Milk/ })
    swipe(milk, -120)
    await screen.findByRole('button', { name: 'Remove Milk from list' })
    fireEvent.click(milk)
    await waitFor(() => expect(removeBtn('Milk')).toBeNull())
    expect((await db.entries.toArray())[0].status).toBe('to_buy')
    fireEvent.click(milk) // now a normal tap
    await screen.findByText(/ticked by Sam/i)
  })
  it('the Undo strip sits above the Finish bar and goes away when the person does something else', async () => {
    const { place } = await listOf(['Milk', 'Bread'])
    view(place)
    swipe(await screen.findByRole('button', { name: /^Milk/ }), -120)
    fireEvent.click(await screen.findByRole('button', { name: 'Remove Milk from list' }))
    const strip = await screen.findByRole('status', { name: 'Removed' })
    expect(strip.classList.contains('above-bar')).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: /^Bread/ }))
    await waitFor(() => expect(screen.queryByRole('status', { name: 'Removed' })).toBeNull())
  })
  it('does not offer it for something already in the basket', async () => {
    const { place, entries } = await listOf(['Milk'])
    await tick(ctx(), entries[0])
    view(place)
    swipe(await screen.findByRole('button', { name: /^Milk/ }), -120)
    expect(removeBtn('Milk')).toBeNull()
  })
  it('closes again when the person taps elsewhere', async () => {
    const { place } = await listOf(['Milk', 'Bread'])
    view(place)
    swipe(await screen.findByRole('button', { name: /^Milk/ }), -120)
    await screen.findByRole('button', { name: 'Remove Milk from list' })
    fireEvent.touchStart(await screen.findByRole('button', { name: /^Bread/ }), { touches: [{ clientX: 100, clientY: 300 }] })
    await waitFor(() => expect(removeBtn('Milk')).toBeNull())
  })
})

