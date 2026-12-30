import { useEffect, useState } from 'react'
import { fuzzyFilter } from '../../shared/fuzzy'
import { CommitInput } from '../components/CommitInput'
import { useUndo } from '../components/Undo'
import { addEntry, editEntry, moveToList, removeEntry, restoreEntry } from '../data/entries'
import { useDataCtx, useItems, useOpenEntries, usePlaces, useShops, useSources } from '../data/hooks'
import { ValidationError } from '../data/ops'
import { byPosition } from '../data/positions'
import { go, hashQuery } from '../router'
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
  const placeId = picked ?? given ?? defaultPlace(c.householdId, places)
  useEffect(() => { if (placeId && places.some((p) => p.id === placeId)) rememberPlace(c.householdId, placeId) }, [c.householdId, placeId, places])
  const fromHome = !given
  const [q, setQ] = useState('')
  const undo = useUndo()
  const [focusItem] = useState(() => hashQuery().get('added')) // set when returning from creating an item: its quantity box gets the cursor
  const [scope, setScope] = useState<'place' | 'all'>('place')
  const [justAdded, setJustAdded] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const place = places.find((p) => p.id === placeId)
  const searching = q.trim() !== '' || scope === 'all'
  const shops = useShops(placeId ?? '')
  const [shopPick, setShopPick] = useState<{ place: string; shop: string } | null>(() => (given && hashQuery().get('shop') ? { place: given, shop: hashQuery().get('shop') as string } : null))
  const shop = shopPick && shopPick.place === placeId && shops.some((s) => s.id === shopPick.shop) ? shopPick.shop : ''
  const shopName = nameOf(shops.find((s) => s.id === shop))
  const listPath = `place/${placeId}${shop ? `?shop=${shop}` : ''}` // back to the same list, still showing the shop
  const run = async (fn: () => Promise<unknown>) => {
    undo.clear() // any new action replaces the Undo strip
    try { await fn(); setError(null) } catch (e) { if (e instanceof ValidationError) setError(e.message); else throw e }
  }

  const header = (
    <>
      <Top title="I need something" sub={placeId ? `For ${nameOf(place)}` : 'Which list is it for?'} backLabel={fromHome ? 'Lists' : 'Back'} onBack={() => go(fromHome || !placeId ? '' : listPath)} />
      {error && <div className="notice" role="alert">{error}</div>}
      <div className="seg" role="group" aria-label="Add to which list">
        {places.map((p) => <button key={p.id} className={p.id === placeId ? 'on' : ''} aria-pressed={p.id === placeId} onClick={() => { undo.clear(); setPicked(p.id) }}>{nameOf(p)}</button>)}
      </div>
    </>
  )
  if (!placeId) return <>{header}{places.length === 0 ? <p className="empty">Add a place in Settings first.</p> : <p className="empty">Tap a list above to choose where it goes.</p>}</>

  const pool = scope === 'place' ? items.filter((i) => sources.some((s) => s.item_id === i.id && s.place_id === placeId && (!shop || ((s.shop_id as string) || '') === shop))) : items
  const sorted = [...pool].sort((a, b) => nameOf(a).localeCompare(nameOf(b), 'en'))
  const matches = q.trim() ? fuzzyFilter(sorted, nameOf, q) : sorted
  const shopFor = (itemId: string) => shop || (sources.filter((s) => s.item_id === itemId && s.place_id === placeId).sort(byPosition)[0]?.shop_id as string) || null
  const placeName = (id: unknown) => nameOf(places.find((p) => p.id === id))

  const toggle = (itemId: string, here: { id: string } | undefined) => {
    if (here) return run(async () => { await removeEntry(c, here.id); undo.offer(`Removed ${nameOf(items.find((i) => i.id === itemId))}`, () => restoreEntry(c, here.id)) })
    setJustAdded(itemId)
    return run(() => addEntry(c, { itemId, placeId, shopId: shopFor(itemId), quantity: '' }))
  }
  // One way to make an item: the same form as Inventory, with what is known filled in. Saving there adds it to this list and returns here.
  const create = () => {
    const query = new URLSearchParams({ new: q.trim(), place: placeId ?? '', shop, back: `need/${placeId}` })
    go(`inventory?${query}`)
  }

  return (
    <>
      {header}
      <input className="search" type="search" autoFocus placeholder="Search, e.g. milk powder" value={q} onChange={(e) => { undo.clear(); setQ(e.target.value) }} aria-label="Search items" />
      {placeId && shops.length > 0 && (
        <div className="seg" role="group" aria-label="Add under which shop">
          <button className={!shop ? 'on' : ''} aria-pressed={!shop} onClick={() => { undo.clear(); setShopPick(null) }}>Any shop</button>
          {shops.map((s) => <button key={s.id} className={s.id === shop ? 'on' : ''} aria-pressed={s.id === shop} onClick={() => { undo.clear(); setShopPick({ place: placeId, shop: s.id }) }}>{nameOf(s)}</button>)}
        </div>
      )}
      <div className="seg" role="group" aria-label="Where to search">
        <button className={scope === 'place' ? 'on' : ''} onClick={() => { undo.clear(); setScope('place') }}>Items at {shopName || nameOf(place)}</button>
        <button className={scope === 'all' ? 'on' : ''} onClick={() => { undo.clear(); setScope('all') }}>All items</button>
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
      {items.length === 0 && scope === 'all' && !q.trim() && <p className="empty">No items yet. Type a name above to create one.</p>}
      {undo.strip}
      <div className="bar"><button className="btn primary big" onClick={() => go(listPath)}>Done</button></div>
    </>
  )
}
