import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SessionContext, type Session } from '../../src/client/auth/session'
import { addEntry, tick } from '../../src/client/data/entries'
import { addItem } from '../../src/client/data/items'
import { addPlace, addShop } from '../../src/client/data/places'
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

const row = (name: string) => screen.getByRole('button', { name: new RegExp(`^${name}`) })
const open = async () => (await db.entries.toArray()).filter((e) => e.status === 'to_buy')

describe('searching', () => {
  it('finds items with typos ("mlik" finds Milk powder)', async () => {
    const { ntuc } = await setup()
    view(ntuc)
    fireEvent.click(await screen.findByRole('button', { name: 'All items' }))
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
    fireEvent.click(screen.getByRole('button', { name: 'All items' }))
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

describe('creating a new item from the same screen', () => {
  it('creates the item, its place link and the entry together, and stays here with the quantity box ready', async () => {
    const { ntuc } = await setup()
    view(ntuc)
    search('Tofu')
    fireEvent.click(await screen.findByRole('button', { name: /Create "Tofu"/ }))
    const qty = await screen.findByLabelText('Quantity for Tofu')
    expect(document.activeElement).toBe(qty)
    const item = (await db.items.toArray()).find((i) => i.name === 'Tofu')!
    expect((await open())[0]).toMatchObject({ item_id: item.id, place_id: ntuc })
    expect((await db.sources.toArray()).some((s) => s.item_id === item.id && s.place_id === ntuc)).toBe(true)
    expect(location.hash).not.toBe(`#/place/${ntuc}`)
  })
})

describe('choosing the list on the same screen', () => {
  it('shows every place as a choice, with the one you came from selected', async () => {
    const { ntuc } = await setup()
    view(ntuc)
    const group = await screen.findByRole('group', { name: 'Add to which list' })
    expect((await within(group).findByRole('button', { name: 'NTUC' })).getAttribute('aria-pressed')).toBe('true')
    expect(within(group).getByRole('button', { name: 'Malaysia' }).getAttribute('aria-pressed')).toBe('false')
  })

  it('switching the list changes where items are added and which items are listed first', async () => {
    const { ntuc, malaysia, india, atta } = await setup()
    view(ntuc)
    fireEvent.click(await within(await screen.findByRole('group', { name: 'Add to which list' })).findByRole('button', { name: 'India' }))
    fireEvent.click(await screen.findByRole('button', { name: /^Atta flour/ }))
    await screen.findByLabelText('Quantity for Atta flour')
    expect((await open())[0]).toMatchObject({ item_id: atta, place_id: india })
    expect((await open()).some((e) => e.place_id === ntuc || e.place_id === malaysia)).toBe(false)
  })

  it('Done goes to the list that was chosen', async () => {
    const { malaysia } = await setup()
    view()
    fireEvent.click(await screen.findByRole('button', { name: 'Malaysia' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Done' }))
    await waitFor(() => expect(location.hash).toBe(`#/place/${malaysia}`))
  })
})

describe('from the home screen', () => {
  it('asks which list first, then works the same way', async () => {
    const { ntuc, rice } = await setup()
    view()
    fireEvent.click(await screen.findByRole('button', { name: 'NTUC' }))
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
  const shopGroup = () => screen.findByRole('group', { name: 'Add under which shop' })

  it('offers the places shops, with "Any shop" selected, and no shop row for a place without shops', async () => {
    const { sg, other } = await singapore()
    view(sg)
    expect(screen.queryByRole('group', { name: 'Add under which shop' })).toBeNull() // browsing: the shop headings do this job
    search('i')
    const group = await shopGroup()
    expect((await within(group).findByRole('button', { name: 'Any shop' })).getAttribute('aria-pressed')).toBe('true')
    expect(within(group).getByRole('button', { name: 'Avighna' })).toBeTruthy()
    fireEvent.click(within(await screen.findByRole('group', { name: 'Add to which list' })).getByRole('button', { name: 'India' }))
    await waitFor(() => expect(screen.queryByRole('group', { name: 'Add under which shop' })).toBeNull())
    expect(other).toBeTruthy()
  })

  it('files a new entry under the chosen shop, even for an item whose usual shop is different', async () => {
    const { sg, avighna, rice } = await singapore()
    view(sg)
    fireEvent.click(await screen.findByRole('button', { name: 'All items' }))
    fireEvent.click(await within(await shopGroup()).findByRole('button', { name: 'Avighna' }))
    fireEvent.click(await screen.findByRole('button', { name: /^Rice/ }))
    await screen.findByLabelText('Quantity for Rice')
    expect((await open())[0]).toMatchObject({ item_id: rice, place_id: sg, shop_id: avighna })
  })

  it('with a shop chosen, lists that shop\'s items first; with Any shop, all of the place\'s items', async () => {
    const { sg } = await singapore()
    view(sg)
    search('i')
    expect(await screen.findByRole('button', { name: /^Cauliflower/ })).toBeTruthy()
    expect(screen.getByRole('button', { name: /^Rice/ })).toBeTruthy()
    fireEvent.click(within(await shopGroup()).getByRole('button', { name: 'NTUC' }))
    await waitFor(() => expect(screen.queryByRole('button', { name: /^Cauliflower/ })).toBeNull())
    expect(screen.getByRole('button', { name: /^Rice/ })).toBeTruthy()
  })

  it('with Any shop an entry goes under the item\'s usual shop', async () => {
    const { sg, avighna, cauli } = await singapore()
    view(sg)
    search('cauli')
    fireEvent.click(await screen.findByRole('button', { name: /^Cauliflower/ }))
    await screen.findByLabelText('Quantity for Cauliflower')
    expect((await open())[0]).toMatchObject({ item_id: cauli, shop_id: avighna })
  })

  it('a newly created item goes under the chosen shop', async () => {
    const { sg, ntuc } = await singapore()
    view(sg)
    search('Tofu')
    fireEvent.click(await within(await shopGroup()).findByRole('button', { name: 'NTUC' }))
    fireEvent.click(await screen.findByRole('button', { name: /Create "Tofu"/ }))
    await screen.findByLabelText('Quantity for Tofu')
    expect((await open())[0]).toMatchObject({ place_id: sg, shop_id: ntuc })
  })
})

describe('double taps on Create', () => {
  it('make one item and one entry, and the Create card goes away once it is made', async () => {
    const { ntuc } = await setup()
    view(ntuc)
    search('Tofu')
    const create = await screen.findByRole('button', { name: /Create "Tofu"/ })
    fireEvent.click(create); fireEvent.click(create)
    await screen.findByLabelText('Quantity for Tofu')
    await new Promise((r) => setTimeout(r, 100))
    expect((await db.items.toArray()).filter((i) => i.name === 'Tofu')).toHaveLength(1)
    expect(await open()).toHaveLength(1)
    expect(screen.queryByRole('button', { name: /Create "Tofu"/ })).toBeNull()
  })
})

