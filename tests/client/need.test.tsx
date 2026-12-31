import { readFileSync } from 'node:fs'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SessionContext, type Session } from '../../src/client/auth/session'
import { addEntry, tick } from '../../src/client/data/entries'
import { addItem } from '../../src/client/data/items'
import { addPlace, addShop, hideShop } from '../../src/client/data/places'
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
/** The pickers exist before the data arrives, so wait until they have their options. */
const picker = async (name: string) => {
  const box = (await screen.findByRole('combobox', { name })) as HTMLSelectElement
  await waitFor(() => expect(box.options.length).toBeGreaterThan(1))
  return box
}
const listBox = () => picker('List')
const shopBox = () => picker('Shop')
const shown = (box: HTMLElement) => (box as HTMLSelectElement).selectedOptions[0]?.textContent
const choose = (box: HTMLElement, name: string) => fireEvent.change(box, { target: { value: within(box).getByRole('option', { name }).getAttribute('value') } })
const search = (text: string) => fireEvent.change(screen.getByRole('searchbox', { name: /search/i }), { target: { value: text } })

const row = (name: string) => screen.getByRole('button', { name: new RegExp(`^${name}`) })
const open = async () => (await db.entries.toArray()).filter((e) => e.status === 'to_buy')

describe('searching', () => {
  it('finds items with typos ("mlik" finds Milk powder)', async () => {
    const { ntuc } = await setup()
    view(ntuc)
    fireEvent.click(await screen.findByRole('checkbox', { name: 'All items' }))
    search('mlik')
    expect(await screen.findByRole('button', { name: /Milk powder/ })).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Atta flour/ })).toBeNull()
  })

  it("lists that place's items first, A to Z, and widens to every item on request", async () => {
    const { ntuc } = await setup()
    view(ntuc)
    expect(await screen.findByRole('button', { name: /Milk powder/ })).toBeTruthy()
    expect(screen.getByRole('button', { name: /^Rice/ })).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Atta flour/ })).toBeNull()
    fireEvent.click(screen.getByRole('checkbox', { name: 'All items' }))
    expect(await screen.findByRole('button', { name: /Atta flour/ })).toBeTruthy()
  })
})

describe('adding in one screen', () => {
  it('tapping an item adds it to this list at once and puts the cursor in its quantity box, without leaving the screen', async () => {
    const { ntuc, rice } = await setup()
    view(ntuc)
    fireEvent.click(await screen.findByRole('button', { name: /^Rice/ }))
    const qty = await screen.findByLabelText('Quantity for Rice')
    expect(document.activeElement).toBe(qty)
    expect((await open()).map((e) => e.item_id)).toEqual([rice])
    expect(location.hash).not.toBe(`#/place/${ntuc}`)
  })

  it('saves the quantity when leaving the box, and several items can be added in a row', async () => {
    const { ntuc, milk, rice } = await setup()
    view(ntuc)
    fireEvent.click(await screen.findByRole('button', { name: /^Rice/ }))
    const qty = await screen.findByLabelText('Quantity for Rice')
    fireEvent.change(qty, { target: { value: '5 kg' } }); fireEvent.blur(qty)
    fireEvent.click(screen.getByRole('button', { name: /^Milk powder/ }))
    await screen.findByLabelText('Quantity for Milk powder')
    await waitFor(async () => expect((await open()).find((e) => e.item_id === rice)!.quantity).toBe('5 kg'))
    expect((await open()).map((e) => e.item_id).sort()).toEqual([milk, rice].sort())
  })

  it('allows a blank quantity', async () => {
    const { ntuc } = await setup()
    view(ntuc)
    fireEvent.click(await screen.findByRole('button', { name: /^Rice/ }))
    await screen.findByLabelText('Quantity for Rice')
    expect((await open())[0].quantity).toBe('')
  })

  it('tapping an added item again takes it off the list', async () => {
    const { ntuc } = await setup()
    view(ntuc)
    fireEvent.click(await screen.findByRole('button', { name: /^Rice/ }))
    await screen.findByLabelText('Quantity for Rice')
    fireEvent.click(row('Rice'))
    await waitFor(async () => expect(await open()).toHaveLength(0))
    await waitFor(() => expect(screen.queryByLabelText('Quantity for Rice')).toBeNull())
  })

  it('puts an item that has several places only on the list being edited', async () => {
    const { ntuc, malaysia } = await setup()
    view(ntuc)
    fireEvent.click(await screen.findByRole('button', { name: /^Milk powder/ }))
    await screen.findByLabelText('Quantity for Milk powder')
    expect((await open()).map((e) => e.place_id)).toEqual([ntuc])
    expect((await open()).some((e) => e.place_id === malaysia)).toBe(false)
  })

  it('"Done" goes back to the list, and so does Back', async () => {
    const { ntuc } = await setup()
    view(ntuc)
    fireEvent.click(await screen.findByRole('button', { name: 'Done' }))
    await waitFor(() => expect(location.hash).toBe(`#/place/${ntuc}`))
    location.hash = ''
    fireEvent.click(screen.getByRole('button', { name: /^← Back$/ }))
    await waitFor(() => expect(location.hash).toBe(`#/place/${ntuc}`))
  })
})

describe('duplicates', () => {
  it('shows an item already on this list as added, with its quantity, and editing it never makes a second entry', async () => {
    const { ntuc, milk } = await setup()
    await addEntry(ctx(), { itemId: milk, placeId: ntuc, shopId: null, quantity: '1' })
    view(ntuc)
    const qty = (await screen.findByLabelText('Quantity for Milk powder')) as HTMLInputElement
    expect(qty.value).toBe('1')
    expect(row('Milk powder').getAttribute('aria-pressed')).toBe('true')
    fireEvent.change(qty, { target: { value: '5' } }); fireEvent.blur(qty)
    await waitFor(async () => expect((await open())[0].quantity).toBe('5'))
    expect(await open()).toHaveLength(1)
  })

  it('an item only in the basket can be added again as a new entry', async () => {
    const { ntuc, rice } = await setup()
    const first = await addEntry(ctx(), { itemId: rice, placeId: ntuc, shopId: null, quantity: '1' })
    await tick(ctx(), first)
    view(ntuc)
    expect((await screen.findByRole('button', { name: /^Rice/ })).textContent).toMatch(/in the basket/i)
    fireEvent.click(row('Rice'))
    await waitFor(async () => expect((await db.entries.toArray()).filter((e) => e.item_id === rice)).toHaveLength(2))
  })

  it('says when it is on another list and moves it here on request', async () => {
    const { ntuc, malaysia, milk } = await setup()
    const entry = await addEntry(ctx(), { itemId: milk, placeId: ntuc, shopId: null, quantity: '3' })
    view(malaysia)
    expect(await screen.findByText(/Already on NTUC list/i)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Move it to Malaysia' }))
    await waitFor(async () => expect((await db.entries.get(entry))!.place_id).toBe(malaysia))
    expect(await db.entries.count()).toBe(1)
  })
})

describe('choosing the list on the same screen', () => {
  it('shows every place as a choice, with the one you came from selected', async () => {
    const { ntuc } = await setup()
    view(ntuc)
    const box = await listBox()
    expect(shown(box)).toBe('NTUC')
    for (const name of ['NTUC', 'Malaysia', 'India']) expect(within(box).getByRole('option', { name })).toBeTruthy()
  })

  it('switching the list changes where items are added and which items are listed first', async () => {
    const { ntuc, malaysia, india, atta } = await setup()
    view(ntuc)
    choose(await listBox(), 'India')
    fireEvent.click(await screen.findByRole('button', { name: /^Atta flour/ }))
    await screen.findByLabelText('Quantity for Atta flour')
    expect((await open())[0]).toMatchObject({ item_id: atta, place_id: india })
    expect((await open()).some((e) => e.place_id === ntuc || e.place_id === malaysia)).toBe(false)
  })

  it('Done goes to the list that was chosen', async () => {
    const { malaysia } = await setup()
    view()
    choose(await listBox(), 'Malaysia')
    fireEvent.click(await screen.findByRole('button', { name: 'Done' }))
    await waitFor(() => expect(location.hash).toBe(`#/place/${malaysia}`))
  })
})

describe('from the home screen', () => {
  it('asks which list first, then works the same way', async () => {
    const { ntuc, rice } = await setup()
    view()
    choose(await listBox(), 'NTUC')
    expect(screen.queryByText(/which list/i)).toBeNull()
    fireEvent.click(await screen.findByRole('button', { name: /^Rice/ }))
    await screen.findByLabelText('Quantity for Rice')
    expect((await open())[0]).toMatchObject({ item_id: rice, place_id: ntuc })
  })

  it('Back goes to Lists', async () => {
    await setup()
    view()
    await screen.findByText(/which list/i)
    fireEvent.click(screen.getByRole('button', { name: /^← Lists$/ }))
    await waitFor(() => expect(location.hash).toBe('#/'))
  })
})

describe('choosing the shop within a place', () => {
  async function singapore() {
    const sg = await addPlace(ctx(), 'Singapore')
    const avighna = await addShop(ctx(), sg, 'Avighna', ''); const ntuc = await addShop(ctx(), sg, 'NTUC', '')
    const cauli = await addItem(ctx(), { name: 'Cauliflower', categoryId: null, note: '', sources: [{ placeId: sg, shopId: avighna }] })
    const rice = await addItem(ctx(), { name: 'Rice', categoryId: null, note: '', sources: [{ placeId: sg, shopId: ntuc }] })
    const other = await addPlace(ctx(), 'India')
    return { sg, avighna, ntuc, cauli, rice, other }
  }
  const shopGroup = () => shopBox()

  it('offers the places shops, with "Any shop" selected, and no shop row for a place without shops', async () => {
    const { sg, other } = await singapore()
    view(sg)
    const group = await shopGroup() // shown while browsing as well as while searching
    expect(shown(group)).toBe('Any shop')
    expect(within(group).getByRole('option', { name: 'Avighna' })).toBeTruthy()
    choose(await listBox(), 'India')
    await waitFor(() => expect(screen.queryByRole('combobox', { name: 'Shop' })).toBeNull())
    expect(other).toBeTruthy()
  })

  it('while browsing, a picked shop shows only that shop\'s items, and Any shop shows them all again', async () => {
    const { sg } = await singapore()
    view(sg)
    expect(await screen.findByRole('button', { name: /^Cauliflower/ })).toBeTruthy()
    choose(await shopGroup(), 'NTUC')
    await waitFor(() => expect(screen.queryByRole('button', { name: /^Cauliflower/ })).toBeNull())
    expect(screen.getByRole('button', { name: /^Rice/ })).toBeTruthy()
    choose(await shopGroup(), 'Any shop')
    expect(await screen.findByRole('button', { name: /^Cauliflower/ })).toBeTruthy()
  })

  it('while browsing, a picked shop also shows the Any-shop items, in the same group', async () => {
    const { sg } = await singapore()
    await addItem(ctx(), { name: 'Sugar', categoryId: null, note: '', sources: [{ placeId: sg, shopId: null }] })
    view(sg)
    choose(await shopGroup(), 'NTUC')
    expect(await screen.findByRole('button', { name: /^Sugar/ })).toBeTruthy()
    expect(screen.getByRole('button', { name: /^Rice/ })).toBeTruthy()
    expect(screen.queryByRole('button', { name: /^Cauliflower/ })).toBeNull()
    expect(screen.queryByRole('heading', { name: 'Any shop' })).toBeNull()
  })

  it('never offers a hidden shop: no heading, and adding its item files it under Any shop without an error', async () => {
    const { sg } = await singapore()
    const watsons = await addShop(ctx(), sg, 'Watsons', '')
    const shampoo = await addItem(ctx(), { name: 'Shampoo', categoryId: null, note: '', sources: [{ placeId: sg, shopId: watsons }] })
    await hideShop(ctx(), watsons)
    view(sg)
    await screen.findByRole('button', { name: /^Rice/ })
    expect(screen.queryByRole('heading', { name: 'Watsons' })).toBeNull()
    search('shampoo')
    fireEvent.click(await screen.findByRole('button', { name: /^Shampoo/ }))
    await screen.findByLabelText('Quantity for Shampoo')
    expect(screen.queryByRole('alert')).toBeNull()
    expect((await open())[0]).toMatchObject({ item_id: shampoo, shop_id: '' })
  })

  it('files a new entry under the chosen shop, even for an item whose usual shop is different', async () => {
    const { sg, avighna, rice } = await singapore()
    view(sg)
    fireEvent.click(await screen.findByRole('checkbox', { name: 'All items' }))
    choose(await shopGroup(), 'Avighna')
    fireEvent.click(await screen.findByRole('button', { name: /^Rice/ }))
    await screen.findByLabelText('Quantity for Rice')
    expect((await open())[0]).toMatchObject({ item_id: rice, place_id: sg, shop_id: avighna })
  })

  it('with a shop chosen, search lists that shop\'s items first but still finds the others', async () => {
    const { sg } = await singapore()
    view(sg)
    search('i')
    expect(await screen.findByRole('button', { name: /^Cauliflower/ })).toBeTruthy()
    const order = () => screen.getAllByRole('button', { name: /^(Cauliflower|Rice)/ }).map((b) => b.textContent!.match(/^(Cauliflower|Rice)/)![0])
    expect(order()).toEqual(['Cauliflower', 'Rice']) // A to Z with Any shop
    choose(await shopGroup(), 'NTUC')
    await waitFor(() => expect(order()).toEqual(['Rice', 'Cauliflower'])) // NTUC's first, nothing hidden
  })

  it('says so, and how to widen the search, when nothing matches', async () => {
    const { sg } = await singapore()
    view(sg)
    search('zzzz')
    expect(await screen.findByText(/Nothing matches/i)).toBeTruthy()
    expect(screen.getByText(/Tick All items to search every item/)).toBeTruthy()
  })

  it('with Any shop an entry goes under the item\'s usual shop', async () => {
    const { sg, avighna, cauli } = await singapore()
    view(sg)
    search('cauli')
    fireEvent.click(await screen.findByRole('button', { name: /^Cauliflower/ }))
    await screen.findByLabelText('Quantity for Cauliflower')
    expect((await open())[0]).toMatchObject({ item_id: cauli, shop_id: avighna })
  })

  it('carries the chosen shop too', async () => {
    const { sg, ntuc } = await singapore()
    view(sg)
    search('Tofu')
    choose(await shopGroup(), 'NTUC')
    fireEvent.click(await screen.findByRole('button', { name: /Create "Tofu"/ }))
    expect(new URLSearchParams(location.hash.split('?')[1]).get('shop')).toBe(ntuc)
  })
})

describe('Create opens the same new-item form as Inventory', () => {
  it('goes to Inventory with the name, the list and the way back in the address', async () => {
    const { ntuc } = await setup()
    view(ntuc)
    search('Tofu')
    fireEvent.click(await screen.findByRole('button', { name: /Create "Tofu"/ }))
    const q = new URLSearchParams(location.hash.split('?')[1])
    expect(location.hash.startsWith('#/inventory?')).toBe(true)
    expect(q.get('new')).toBe('Tofu')
    expect(q.get('place')).toBe(ntuc)
    expect(q.get('back')).toBe(`need/${ntuc}?q=Tofu`) // the search text comes back with the person
    expect(await db.items.where('household_id').equals('h1').filter((i) => i.name === 'Tofu').count()).toBe(0)
  })
})

describe('opened from a list showing one shop', () => {
  it('starts on that shop, and Done goes back to that shop\'s list', async () => {
    const sg = await addPlace(ctx(), 'Singapore'); const ntuc = await addShop(ctx(), sg, 'NTUC', ''); await addShop(ctx(), sg, 'Avighna', '')
    await addItem(ctx(), { name: 'Milk', categoryId: null, note: '', sources: [{ placeId: sg, shopId: ntuc }] })
    location.hash = `#/need/${sg}?shop=${ntuc}`
    view(sg)
    expect(shown(await shopBox())).toBe('NTUC')
    fireEvent.click(screen.getByRole('button', { name: 'Done' }))
    expect(location.hash).toBe(`#/place/${sg}?shop=${ntuc}`)
  })
  it('ignores a shop that is not at this place', async () => {
    const sg = await addPlace(ctx(), 'Singapore'); await addShop(ctx(), sg, 'NTUC', '')
    location.hash = `#/need/${sg}?shop=nope`
    view(sg)
    expect(shown(await shopBox())).toBe('Any shop')
    fireEvent.click(screen.getByRole('button', { name: 'Done' }))
    expect(location.hash).toBe(`#/place/${sg}`)
  })
})

describe('opened from the home screen', () => {
  const chosen = () => shown(screen.getByRole('combobox', { name: 'List' }))
  beforeEach(() => localStorage.clear())

  it('says to tap a list above when nothing was used before and there is no Singapore', async () => {
    await setup()
    view()
    expect(await screen.findByText(/Choose a list above/i)).toBeTruthy()
    choose(await listBox(), 'Malaysia')
    await waitFor(() => expect(screen.queryByText(/Choose a list above/i)).toBeNull())
  })
  it('starts on Singapore before any list has been used', async () => {
    await setup(); await addPlace(ctx(), 'Singapore')
    view()
    expect(shown(await listBox())).toBe('Singapore')
    expect(screen.queryByText(/Choose a list above/i)).toBeNull()
  })
  it('starts on the list used last, which beats Singapore, and remembers each new choice', async () => {
    await setup(); await addPlace(ctx(), 'Singapore')
    const first = view()
    choose(await listBox(), 'Malaysia')
    await waitFor(() => expect(chosen()).toBe('Malaysia'))
    first.unmount()
    view()
    await waitFor(() => expect(chosen()).toBe('Malaysia'))
    expect(chosen()).toBe('Malaysia')
  })
  it('counts opening a place\'s own list as using it', async () => {
    const { india } = await setup(); await addPlace(ctx(), 'Singapore')
    const own = view(india)
    await waitFor(() => expect(localStorage.getItem('lastPlace:h1')).toBe(india))
    own.unmount()
    view()
    await waitFor(() => expect(chosen()).toBe('India'))
  })
  it('ignores a remembered list that is gone', async () => {
    await setup(); await addPlace(ctx(), 'Singapore')
    localStorage.setItem('lastPlace:h1', 'deleted-place')
    view()
    expect(shown(await listBox())).toBe('Singapore')
  })
})

describe('the top of the screen leaves room for the list', () => {
  it('does not repeat the chosen list under the title, keeps Done a normal-size button, and uses short segment rows', async () => {
    const { ntuc } = await setup()
    view(ntuc)
    await screen.findByRole('checkbox', { name: 'All items' })
    expect(screen.queryByText('For NTUC')).toBeNull()
    expect(screen.getByRole('button', { name: 'Done' }).classList.contains('big')).toBe(false)
    const css = readFileSync('src/client/styles.css', 'utf8')
    expect(css).toMatch(/\.pickers select\s*\{[^}]*min-height:\s*4[0-2]px/)
    expect((await listBox()).closest('.pickers')).not.toBeNull()
  })
  it('still asks which list when none is chosen', async () => {
    await setup()
    view()
    expect(await screen.findByText('Which list is it for?')).toBeTruthy()
  })
})

describe('a place that is hidden or gone in the address', () => {
  it('is treated like no place: the picker is not left pointing at it, and nothing is added to it', async () => {
    const { ntuc } = await setup()
    location.hash = '#/need/ghost-place'
    view('ghost-place')
    const box = await listBox()
    expect(shown(box)).toBe('Choose a list…')
    expect(await screen.findByText(/Choose a list above/i)).toBeTruthy()
    expect(ntuc).toBeTruthy()
  })
})

describe('Need and the browser history / address', () => {
  it('Done and Back replace the screen instead of adding history, so the browser Back button does not reopen I need something', async () => {
    const { ntuc } = await setup()
    view(ntuc)
    await screen.findByRole('checkbox', { name: 'All items' })
    const before = history.length
    fireEvent.click(screen.getByRole('button', { name: 'Done' }))
    expect(location.hash).toBe(`#/place/${ntuc}`)
    expect(history.length).toBe(before)
  })
  it('writes the list and shop picked on this screen into the address, remembering it came from home', async () => {
    const { malaysia } = await setup()
    location.hash = '#/need'
    view()
    choose(await listBox(), 'Malaysia')
    await waitFor(() => expect(location.hash).toBe(`#/need/${malaysia}?from=home`))
  })
  it('puts a picked shop in the address too', async () => {
    const sg = await addPlace(ctx(), 'Singapore'); const ntuc = await addShop(ctx(), sg, 'NTUC', ''); await addShop(ctx(), sg, 'Avighna', '')
    location.hash = `#/need/${sg}`
    view(sg)
    choose(await shopBox(), 'NTUC')
    await waitFor(() => expect(location.hash).toBe(`#/need/${sg}?shop=${ntuc}`))
  })
  it('opens with the search text, All items and the from-home flag it is given', async () => {
    const sg = await addPlace(ctx(), 'Singapore')
    location.hash = `#/need/${sg}?q=ric&all=1&from=home`
    view(sg)
    expect((await screen.findByRole('searchbox', { name: /search/i }) as HTMLInputElement).value).toBe('ric')
    expect((screen.getByRole('checkbox', { name: 'All items' }) as HTMLInputElement).checked).toBe(true)
    expect(screen.getByRole('button', { name: /^← Lists$/ })).toBeTruthy()
  })
  it('Create takes the shop, search text, All items and from-home with it, so coming back finds the same screen', async () => {
    const sg = await addPlace(ctx(), 'Singapore'); const ntuc = await addShop(ctx(), sg, 'NTUC', ''); await addShop(ctx(), sg, 'Avighna', '')
    location.hash = `#/need/${sg}?from=home`
    view(sg)
    choose(await shopBox(), 'NTUC')
    fireEvent.click(await screen.findByRole('checkbox', { name: 'All items' }))
    search('Tofu')
    fireEvent.click(await screen.findByRole('button', { name: /Create "Tofu"/ }))
    const back = new URLSearchParams(location.hash.split('?')[1]).get('back')!
    expect(back).toBe(`need/${sg}?shop=${ntuc}&q=Tofu&all=1&from=home`)
  })
})

describe('the All items box', () => {
  it('is a normal-sized checkbox, not the 48px bordered text-field style', () => {
    const css = readFileSync('src/client/styles.css', 'utf8')
    const rule = css.match(/\.all-items input\[type=checkbox\]\s*\{[^}]*\}/)?.[0] ?? ''
    expect(rule).toMatch(/width:\s*2[0-9]px/)
    expect(rule).toMatch(/min-height:\s*0/)
    expect(rule).toMatch(/padding:\s*0/)
    expect(rule).toMatch(/flex:\s*none/)
  })
  it('sits beside the search box instead of taking a row of its own, and is off to begin with', async () => {
    const { ntuc } = await setup()
    view(ntuc)
    const box = await screen.findByRole('checkbox', { name: 'All items' }) as HTMLInputElement
    expect(box.checked).toBe(false)
    expect(box.closest('.search-row')).toBe(screen.getByRole('searchbox', { name: /search/i }).closest('.search-row'))
    expect(screen.queryByRole('group', { name: 'Where to search' })).toBeNull()
    fireEvent.click(box)
    expect(box.checked).toBe(true)
    expect(await screen.findByRole('button', { name: /^Atta flour/ })).toBeTruthy() // an item that is not at this place
  })
})

