import { useEffect, useState } from 'react'
import { fuzzyFilter } from '../../shared/fuzzy'
import { CommitInput } from '../components/CommitInput'
import { useUndo } from '../components/Undo'
import { addEntry, editEntry, moveToList, removeEntry, restoreEntry } from '../data/entries'
import { useDataCtx, useItems, useOpenEntries, usePlaces, useShops, useSources } from '../data/hooks'
import { ValidationError } from '../data/ops'
import { byPosition } from '../data/positions'
import { go, hashQuery, replace } from '../router'
import { defaultPlace, rememberPlace } from '../lastPlace'
import { PlanBrowse } from './PlanBrowse'
import { Top } from '../ui'

const nameOf = (r: object | undefined) => String((r as { name?: unknown } | undefined)?.name ?? '')

/** "I need something": one screen. Pick the list, search, tap to add (the quantity box is ready), keep going, then Done. */
export function Need({ placeId: given }: { placeId?: string }) {
  const c = useDataCtx()
  const items = useItems()
  const places = usePlaces()
  const sources = useSources()
  const open = useOpenEntries()
  const [picked, setPicked] = useState<string | null>(null)
  // A place in the address that is hidden or gone counts as no place (once the places have loaded).
  const validGiven = given && (places.length === 0 || places.some((p) => p.id === given)) ? given : undefined
  const placeId = picked ?? validGiven ?? defaultPlace(c.householdId, places)
  useEffect(() => { if (placeId && places.some((p) => p.id === placeId)) rememberPlace(c.householdId, placeId) }, [c.householdId, placeId, places])
  const fromHome = !given || hashQuery().get('from') === 'home'
  const [q, setQ] = useState(() => hashQuery().get('q') ?? '')
  const undo = useUndo()
  const [focusItem] = useState(() => hashQuery().get('added')) // set when returning from creating an item: its quantity box gets the cursor
  const [scope, setScope] = useState<'place' | 'all'>(() => (hashQuery().get('all') === '1' ? 'all' : 'place'))
  const [justAdded, setJustAdded] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const place = places.find((p) => p.id === placeId)
  const searching = q.trim() !== '' || scope === 'all'
  const shops = useShops(placeId ?? '')
  const [shopPick, setShopPick] = useState<{ place: string; shop: string } | null>(() => (given && hashQuery().get('shop') ? { place: given, shop: hashQuery().get('shop') as string } : null))
  const shop = shopPick && shopPick.place === placeId && shops.some((s) => s.id === shopPick.shop) ? shopPick.shop : ''
  // What is picked here is written into the address (replacing, not adding), so reloading or coming back shows the same screen.
  useEffect(() => {
    if (!placeId || !location.hash.startsWith('#/need')) return
    const a = new URLSearchParams(location.hash.split('?')[1] ?? '')
    const next = new URLSearchParams()
    if (shop) next.set('shop', shop)
    if (fromHome) next.set('from', 'home')
    for (const k of ['added']) if (a.get(k)) next.set(k, a.get(k)!)
    history.replaceState(null, '', `#/need/${placeId}${next.size ? `?${next}` : ''}`)
  }, [placeId, shop, fromHome])
  const listPath = `place/${placeId}${shop ? `?shop=${shop}` : ''}` // back to the same list, still showing the shop
  const run = async (fn: () => Promise<unknown>) => {
    undo.clear() // any new action replaces the Undo strip
    try { await fn(); setError(null) } catch (e) { if (e instanceof ValidationError) setError(e.message); else throw e }
  }

  const header = (
    <>
      <Top title={fromHome ? 'Plan shopping list' : 'Add to list'} sub={placeId ? undefined : 'Which list is it for?'} backLabel={fromHome ? 'Lists' : 'Back'} onBack={() => replace(fromHome || !placeId ? '' : listPath)} />
      {error && <div className="notice" role="alert">{error}</div>}
      <div className="pickers">
        <select aria-label="List" value={placeId ?? ''} onChange={(e) => { undo.clear(); setPicked(e.target.value || null) }}>
          {!placeId && <option value="">Choose a list…</option>}
          {places.map((p) => <option key={p.id} value={p.id}>{nameOf(p)}</option>)}
        </select>
        {placeId && shops.length > 0 && (
          <select aria-label="Shop" value={shop} onChange={(e) => { undo.clear(); setShopPick(e.target.value ? { place: placeId, shop: e.target.value } : null) }}>
            <option value="">Any shop</option>
            {shops.map((s) => <option key={s.id} value={s.id}>{nameOf(s)}</option>)}
          </select>
        )}
      </div>
    </>
  )
  if (!placeId) return <>{header}{places.length === 0 ? <p className="empty">Add a place in Settings first.</p> : <p className="empty">Choose a list above to see its items.</p>}</>

  const pool = scope === 'place' ? items.filter((i) => sources.some((s) => s.item_id === i.id && s.place_id === placeId)) : items
  const sorted = [...pool].sort((a, b) => nameOf(a).localeCompare(nameOf(b), 'en'))
  const found = q.trim() ? fuzzyFilter(sorted, nameOf, q) : sorted
  // With a shop picked, that shop's items (and Any-shop ones) come first; nothing else is hidden.
  const atShop = (id: unknown) => sources.some((s) => s.item_id === id && s.place_id === placeId && (!s.shop_id || s.shop_id === shop))
  const matches = shop ? [...found.filter((i) => atShop(i.id)), ...found.filter((i) => !atShop(i.id))] : found
  const shownShop = (id: unknown) => !id || shops.some((s) => s.id === id) // not a hidden or deleted shop
  const shopFor = (itemId: string) => shop || (sources.filter((s) => s.item_id === itemId && s.place_id === placeId && shownShop(s.shop_id)).sort(byPosition)[0]?.shop_id as string) || null
  const placeName = (id: unknown) => nameOf(places.find((p) => p.id === id))

  const toggle = (itemId: string, here: { id: string } | undefined) => {
    if (here) return run(async () => { await removeEntry(c, here.id); undo.offer(`Removed ${nameOf(items.find((i) => i.id === itemId))}`, () => restoreEntry(c, here.id)) })
    setJustAdded(itemId)
    return run(() => addEntry(c, { itemId, placeId, shopId: shopFor(itemId), quantity: '' }))
  }
  // One way to make an item: the same form as Inventory, with what is known filled in. Saving there adds it to this list and returns here.
  const create = () => {
    const here = new URLSearchParams()
    if (shop) here.set('shop', shop)
    if (q.trim()) here.set('q', q.trim())
    if (scope === 'all') here.set('all', '1')
    if (fromHome) here.set('from', 'home')
    const query = new URLSearchParams({ new: q.trim(), place: placeId ?? '', shop, back: `need/${placeId}${here.size ? `?${here}` : ''}` })
    go(`inventory?${query}`)
  }

  return (
    <>
      {header}
      <div className="search-row">
        <input className="search" type="search" autoFocus placeholder="Search, e.g. milk powder" value={q} onChange={(e) => { undo.clear(); setQ(e.target.value) }} aria-label="Search items" />
        <label className="all-items"><input type="checkbox" checked={scope === 'all'} onChange={(e) => { undo.clear(); setScope(e.target.checked ? 'all' : 'place') }} /> All items</label>
      </div>
      {!searching && <PlanBrowse placeId={placeId} shopId={shop} focusItem={focusItem} />}
      {searching && matches.map((i) => {
        const here = open.find((e) => e.item_id === i.id && e.place_id === placeId && e.status === 'to_buy')
        const inBasket = !here && open.some((e) => e.item_id === i.id && e.place_id === placeId && e.status === 'in_basket')
        const elsewhere = here ? undefined : open.find((e) => e.item_id === i.id && e.place_id !== placeId && e.status === 'to_buy')
        return (
          <div key={i.id} className={'plan-row' + (here ? ' on' : '')}>
            <button className="tick" aria-pressed={!!here} onClick={() => void toggle(i.id, here)}>
              <span className="box" aria-hidden>{here ? '✓' : ''}</span>
              <span className="grow">
                <span className="name">{nameOf(i)}</span>
                {inBasket && <span className="sub">In the basket. Tap to add it again.</span>}
              </span>
            </button>
            {here && (
              <CommitInput className="qty-in" autoFocus={justAdded === i.id} placeholder="Quantity" aria-label={`Quantity for ${nameOf(i)}`}
                value={String(here.quantity ?? '')} onCommit={(text) => void run(() => editEntry(c, here.id, { quantity: text }))} />
            )}
            {elsewhere && (
              <div className="notice">
                <span className="warn">Already on {placeName(elsewhere.place_id)} list{elsewhere.quantity ? ` (${elsewhere.quantity as string})` : ''}</span>
                <button className="btn small" onClick={() => void run(() => moveToList(c, elsewhere.id, placeId, shopFor(i.id)))}>Move it to {nameOf(place)}</button>
              </div>
            )}
          </div>
        )
      })}
      {q.trim() && !items.some((i) => nameOf(i).trim().toLowerCase() === q.trim().toLowerCase()) && (
        <button className="card row-btn" onClick={() => void create()}>
          <span className="grow"><b>Create "{q.trim()}"</b><span className="muted block">Not in the inventory yet. Opens the new-item form, then adds it to this list.</span></span>
        </button>
      )}
      {searching && q.trim() && matches.length === 0 && <p className="empty">Nothing matches{scope === 'place' ? '. Tick All items to search every item.' : '.'}</p>}
      {items.length === 0 && scope === 'all' && !q.trim() && <p className="empty">No items yet. Type a name above to create one.</p>}
      {undo.strip}
      <div className="bar"><button className="btn primary" onClick={() => replace(listPath)}>Done</button></div>
    </>
  )
}
