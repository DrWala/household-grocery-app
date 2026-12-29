import { useRef, useState } from 'react'
import { fuzzyFilter } from '../../shared/fuzzy'
import { CommitInput } from '../components/CommitInput'
import { addEntry, addNewItemToList, editEntry, moveToList, removeEntry } from '../data/entries'
import { useDataCtx, useItems, useOpenEntries, usePlaces, useShops, useSources } from '../data/hooks'
import { ValidationError } from '../data/ops'
import { byPosition } from '../data/positions'
import { go } from '../router'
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
  const placeId = picked ?? given ?? (places.length === 1 ? places[0].id : undefined)
  const fromHome = !given
  const [q, setQ] = useState('')
  const creating = useRef(false)
  const [scope, setScope] = useState<'place' | 'all'>('place')
  const [justAdded, setJustAdded] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const place = places.find((p) => p.id === placeId)
  const searching = q.trim() !== '' || scope === 'all'
  const shops = useShops(placeId ?? '')
  const [shopPick, setShopPick] = useState<{ place: string; shop: string } | null>(null)
  const shop = shopPick && shopPick.place === placeId && shops.some((s) => s.id === shopPick.shop) ? shopPick.shop : ''
  const shopName = nameOf(shops.find((s) => s.id === shop))
  const run = async (fn: () => Promise<unknown>) => {
    try { await fn(); setError(null) } catch (e) { if (e instanceof ValidationError) setError(e.message); else throw e }
  }

  const header = (
    <>
      <Top title="I need something" sub={placeId ? `For ${nameOf(place)}` : 'Which list is it for?'} backLabel={fromHome ? 'Lists' : 'Back'} onBack={() => go(fromHome || !placeId ? '' : `place/${placeId}`)} />
      {error && <div className="notice" role="alert">{error}</div>}
      <div className="seg" role="group" aria-label="Add to which list">
        {places.map((p) => <button key={p.id} className={p.id === placeId ? 'on' : ''} aria-pressed={p.id === placeId} onClick={() => setPicked(p.id)}>{nameOf(p)}</button>)}
      </div>
      {placeId && shops.length > 0 && searching && (
        <div className="seg" role="group" aria-label="Add under which shop">
          <button className={!shop ? 'on' : ''} aria-pressed={!shop} onClick={() => setShopPick(null)}>Any shop</button>
          {shops.map((s) => <button key={s.id} className={s.id === shop ? 'on' : ''} aria-pressed={s.id === shop} onClick={() => setShopPick({ place: placeId, shop: s.id })}>{nameOf(s)}</button>)}
        </div>
      )}
    </>
  )
  if (!placeId) return <>{header}{places.length === 0 && <p className="empty">Add a place in Settings first.</p>}</>

  const pool = scope === 'place' ? items.filter((i) => sources.some((s) => s.item_id === i.id && s.place_id === placeId && (!shop || ((s.shop_id as string) || '') === shop))) : items
  const sorted = [...pool].sort((a, b) => nameOf(a).localeCompare(nameOf(b), 'en'))
  const matches = q.trim() ? fuzzyFilter(sorted, nameOf, q) : sorted
  const shopFor = (itemId: string) => shop || (sources.filter((s) => s.item_id === itemId && s.place_id === placeId).sort(byPosition)[0]?.shop_id as string) || null
  const placeName = (id: unknown) => nameOf(places.find((p) => p.id === id))

  const toggle = (itemId: string, here: { id: string } | undefined) => {
    if (here) return run(() => removeEntry(c, here.id))
    setJustAdded(itemId)
    return run(() => addEntry(c, { itemId, placeId, shopId: shopFor(itemId), quantity: '' }))
  }
  const create = async () => {
    if (creating.current) return
    creating.current = true
    try {
      await run(async () => {
        const { itemId } = await addNewItemToList(c, { name: q, categoryId: null, placeId, shopId: shop || null, quantity: '' })
        setJustAdded(itemId)
      })
    } finally { creating.current = false }
  }

  return (
    <>
      {header}
      <input className="search" type="search" autoFocus placeholder="Search, e.g. milk powder" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search items" />
      <div className="seg" role="group" aria-label="Where to search">
        <button className={scope === 'place' ? 'on' : ''} onClick={() => setScope('place')}>Items at {shopName || nameOf(place)}</button>
        <button className={scope === 'all' ? 'on' : ''} onClick={() => setScope('all')}>All items</button>
      </div>
      {!searching && <PlanBrowse placeId={placeId} />}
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
          <span className="grow"><b>Create "{q.trim()}"</b><span className="muted block">Not in the inventory yet. Adds it to this list.</span></span>
        </button>
      )}
      {items.length === 0 && !q.trim() && <p className="empty">No items yet. Type a name above to create one.</p>}
      <div className="bar"><button className="btn primary big" onClick={() => go(`place/${placeId}`)}>Done</button></div>
    </>
  )
}
