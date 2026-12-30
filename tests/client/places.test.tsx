import { fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { SessionContext, type Session } from '../../src/client/auth/session'
import { addItem } from '../../src/client/data/items'
import { addCategory, addPlace, addShop, editShop, hidePlace, hideShop, renameCategory, renamePlace, setShowAtHome, unhidePlace, ValidationError } from '../../src/client/data/places'
import { positionAfter } from '../../src/client/data/positions'
import { useCategories, usePlaces, useShops } from '../../src/client/data/hooks'
import { GroceryDb } from '../../src/client/db/db'
import { countPending, peekBatch } from '../../src/client/db/outbox'
import { Settings } from '../../src/client/screens/Settings'

let db: GroceryDb
let n = 0
beforeEach(() => { db = new GroceryDb(`places-${++n}-${Math.random()}`) })
const ctx = (householdId = 'h1') => ({ db, householdId, userId: 'u1' })

const session = (householdId = 'h1', over: Partial<Session> = {}): Session => ({
  user: { id: 'u1', name: 'Sam' },
  households: [{ id: 'h1', name: 'Our home' }, { id: 'h2', name: 'Weekend flat' }],
  db, signOut: async () => {}, signedOut: () => {}, refresh: () => {}, activeHouseholdId: householdId, setActiveHouseholdId: () => {}, ...over,
})
/** Settings rows start closed; open every one so the controls inside can be used. */
const openAll = async (min = 2) => { await waitFor(() => expect(screen.getAllByRole('button', { expanded: false }).length).toBeGreaterThanOrEqual(min)); for (const b of screen.getAllByRole('button', { expanded: false })) fireEvent.click(b) }
const withSession = (s: Session) => ({ children }: { children: React.ReactNode }) => <SessionContext.Provider value={s}>{children}</SessionContext.Provider>

describe('positionAfter', () => {
  it('always sorts after what it was given, however many are added', () => {
    let p = positionAfter(undefined)
    const all = [p]
    for (let i = 0; i < 200; i++) { const next = positionAfter(p); expect(next > p).toBe(true); p = next; all.push(p) }
    expect([...all].sort()).toEqual(all)
    expect(Math.max(...all.map((x) => x.length))).toBeLessThanOrEqual(64)
  })
})

describe('places, shops and categories (data layer)', () => {
  it('adds a place as exactly one waiting change, at the bottom', async () => {
    await addPlace(ctx(), 'NTUC')
    await addPlace(ctx(), 'Avighna')
    expect(await countPending(db, 'h1')).toBe(2)
    const [first] = await peekBatch(db, 'h1', 1)
    expect(first.op).toMatchObject({ table: 'places', kind: 'upsert', fields: { name: 'NTUC', show_at_home: false, hidden_at: null } })
    const { result } = renderHook(() => usePlaces(), { wrapper: withSession(session()) })
    await waitFor(() => expect(result.current?.map((p) => p.name)).toEqual(['NTUC', 'Avighna']))
  })

  it('refuses an empty or blank name with a message and changes nothing', async () => {
    for (const bad of ['', '   ']) await expect(addPlace(ctx(), bad)).rejects.toThrow(ValidationError)
    await expect(addPlace(ctx(), '')).rejects.toThrow(/type a name/i)
    expect(await countPending(db, 'h1')).toBe(0)
  })

  it('trims names and refuses very long ones', async () => {
    await addPlace(ctx(), '  Costco  ')
    expect((await db.places.toArray())[0].name).toBe('Costco')
    await expect(addPlace(ctx(), 'x'.repeat(121))).rejects.toThrow(/too long/i)
  })

  it('renames and toggles "at home quantity"', async () => {
    const id = await addPlace(ctx(), 'NTUC')
    await renamePlace(ctx(), id, 'FairPrice')
    await setShowAtHome(ctx(), id, true)
    expect(await db.places.get(id)).toMatchObject({ name: 'FairPrice', show_at_home: true })
  })

  it('hides a place from choices but keeps it, and can bring it back', async () => {
    const id = await addPlace(ctx(), 'NTUC')
    await hidePlace(ctx(), id)
    const choices = renderHook(() => usePlaces(), { wrapper: withSession(session()) })
    const all = renderHook(() => usePlaces({ includeHidden: true }), { wrapper: withSession(session()) })
    await waitFor(() => expect(all.result.current?.map((p) => p.name)).toEqual(['NTUC']))
    expect(choices.result.current).toEqual([])
    expect(await db.places.get(id)).toBeDefined()
    await unhidePlace(ctx(), id)
    await waitFor(() => expect(choices.result.current?.map((p) => p.name)).toEqual(['NTUC']))
  })

  it('keeps one household\'s places out of another\'s', async () => {
    await addPlace(ctx('h1'), 'Only in home')
    await addPlace(ctx('h2'), 'Only in flat')
    const { result } = renderHook(() => usePlaces(), { wrapper: withSession(session('h2')) })
    await waitFor(() => expect(result.current?.map((p) => p.name)).toEqual(['Only in flat']))
  })

  it('adds, edits and hides shops of a place', async () => {
    const place = await addPlace(ctx(), 'India')
    const shop = await addShop(ctx(), place, 'D Mart', 'big shop')
    await addShop(ctx(), place, 'Medplus', '')
    await editShop(ctx(), shop, { name: 'D-Mart', note: 'second floor' })
    const { result } = renderHook(() => useShops(place), { wrapper: withSession(session()) })
    await waitFor(() => expect(result.current?.map((s) => [s.name, s.note])).toEqual([['D-Mart', 'second floor'], ['Medplus', '']]))
    await hideShop(ctx(), shop)
    await waitFor(() => expect(result.current?.map((s) => s.name)).toEqual(['Medplus']))
  })

  it('refuses a shop for a place that is not there', async () => {
    await expect(addShop(ctx(), 'nope', 'X', '')).rejects.toThrow(/place/i)
  })

  it('adds and renames categories', async () => {
    const id = await addCategory(ctx(), 'Dairy')
    await renameCategory(ctx(), id, 'Dairy and eggs')
    const { result } = renderHook(() => useCategories(), { wrapper: withSession(session()) })
    await waitFor(() => expect(result.current?.map((c) => c.name)).toEqual(['Dairy and eggs']))
  })
})

describe('Settings screen', () => {
  const view = (s = session()) => render(<SessionContext.Provider value={s}><Settings /></SessionContext.Provider>)

  it('lets a person add a place, which appears at once and waits to be sent', async () => {
    view()
    fireEvent.change(screen.getByLabelText('New place name'), { target: { value: 'Costco' } })
    fireEvent.click(screen.getByRole('button', { name: /add place/i }))
    expect(await screen.findByText('Costco')).toBeTruthy()
    expect(await countPending(db, 'h1')).toBe(1)
    expect((screen.getByLabelText('New place name') as HTMLInputElement).value).toBe('')
  })

  it('says what is wrong instead of adding a blank place', async () => {
    view()
    fireEvent.click(screen.getByRole('button', { name: /add place/i }))
    expect(await screen.findByRole('alert')).toBeTruthy()
    expect(await countPending(db, 'h1')).toBe(0)
  })

  it('adds a shop to a place and a category', async () => {
    const id = await addPlace(ctx(), 'India')
    view()
    await openAll()
    fireEvent.change(await screen.findByLabelText('New shop in India'), { target: { value: 'D Mart' } })
    fireEvent.click(screen.getByRole('button', { name: /add shop/i }))
    expect(await screen.findByText(/D Mart/)).toBeTruthy()
    fireEvent.change(screen.getByLabelText('New category name'), { target: { value: 'Spices' } })
    fireEvent.click(screen.getByRole('button', { name: /add category/i }))
    expect(await screen.findByText('Spices')).toBeTruthy()
    expect(await db.shops.where('household_id').equals('h1').count()).toBe(1)
    expect((await db.shops.toArray())[0].place_id).toBe(id)
  })

  it('hides a place and shows it under hidden places', async () => {
    await addPlace(ctx(), 'NTUC')
    view()
    await openAll()
    fireEvent.click(await screen.findByRole('button', { name: /hide NTUC/i }))
    expect(await screen.findByText(/Hide NTUC\?/)).toBeTruthy()
    expect(screen.queryByText(/hidden places/i)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Yes, hide it' }))
    expect(await screen.findByText(/hidden places/i)).toBeTruthy()
    fireEvent.click(await screen.findByRole('button', { name: /show NTUC again/i }))
    await waitFor(() => expect(screen.queryByText(/hidden places/i)).toBeNull())
  })

  it('switches household for real', () => {
    const calls: string[] = []
    view(session('h1', { setActiveHouseholdId: (id) => calls.push(id) }))
    fireEvent.click(screen.getByRole('button', { name: 'Weekend flat' }))
    expect(calls).toEqual(['h2'])
  })

  it('still shows who is signed in and signs out', () => {
    let out = 0
    view(session('h1', { signOut: async () => { out++ } }))
    expect(screen.getByText(/Signed in as Sam/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /sign out/i }))
    fireEvent.click(screen.getByRole('button', { name: 'Yes, sign out' }))
    expect(out).toBe(1)
  })
})

describe('shop notes in Settings', () => {
  it('sets and changes a shop note such as which card to use', async () => {
    const place = await addPlace(ctx(), 'Malaysia')
    const shop = await addShop(ctx(), place, 'Giant', '')
    render(<Settings />, { wrapper: withSession(session()) })
    await openAll()
    fireEvent.click(await screen.findByRole('button', { name: 'Add note' }))
    fireEvent.change(await screen.findByLabelText('Note for shop Giant'), { target: { value: 'Use the blue card' } })
    fireEvent.blur(screen.getByLabelText('Note for shop Giant'))
    await waitFor(async () => expect((await db.shops.get(shop))!.note).toBe('Use the blue card'))
  })
})

describe('categories', () => {
  it('deletes a category after asking, and its items fall back to Other', async () => {
    const dairy = await addCategory(ctx(), 'Dairy')
    const item = await addItem(ctx(), { name: 'Milk', categoryId: dairy, note: '', sources: [] })
    render(<Settings />, { wrapper: withSession(session()) })
    await openAll(1)
    fireEvent.click(await screen.findByRole('button', { name: 'Delete category Dairy' }))
    expect(await screen.findByText(/1 item uses it/i)).toBeTruthy()
    expect((await db.categories.get(dairy))!.deleted_at).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Yes, delete it' }))
    await waitFor(async () => expect((await db.categories.get(dairy))!.deleted_at).not.toBeNull())
    await waitFor(async () => expect((await db.items.get(item))!.category_id).toBeNull())
  })
})

describe('Sign out', () => {
  it('asks first, and only signs out on yes', async () => {
    let out = 0
    render(<SessionContext.Provider value={session('h1', { signOut: async () => { out++ } })}><Settings /></SessionContext.Provider>)
    fireEvent.click(await screen.findByRole('button', { name: 'Sign out' }))
    expect(out).toBe(0)
    fireEvent.click(await screen.findByRole('button', { name: 'No, stay signed in' }))
    expect(out).toBe(0)
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Yes, sign out' }))
    await waitFor(() => expect(out).toBe(1))
  })
})

describe('pressing Enter in the add boxes', () => {
  it('adds a place, a shop and a category', async () => {
    const place = await addPlace(ctx(), 'India')
    render(<Settings />, { wrapper: withSession(session()) })
    await openAll()
    for (const [label, text] of [['New place name', 'Costco'], ['New shop in India', 'DMart'], ['New category name', 'Spices']] as const) {
      fireEvent.change(await screen.findByLabelText(label), { target: { value: text } })
      fireEvent.keyDown(screen.getByLabelText(label), { key: 'Enter' })
    }
    await waitFor(async () => expect((await db.places.toArray()).map((p) => p.name).sort()).toEqual(['Costco', 'India']))
    await waitFor(async () => expect((await db.shops.toArray()).map((p) => p.name)).toEqual(['DMart']))
    await waitFor(async () => expect((await db.categories.toArray()).map((p) => p.name)).toEqual(['Spices']))
    expect(place).toBeTruthy()
  })
})

