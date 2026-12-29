import { useState } from 'react'
import { fuzzyFilter } from '../../shared/fuzzy'
import { CommitInput } from '../components/CommitInput'
import { addEntry, addNewItemToList, editEntry, moveToList, removeEntry } from '../data/entries'
import { useDataCtx, useItems, useOpenEntries, usePlaces, useSources } from '../data/hooks'
import { ValidationError } from '../data/ops'
import { byPosition } from '../data/positions'
import { go } from '../router'
import { Top } from '../ui'

const nameOf = (r: object | undefined) => String((r as { name?: unknown } | undefined)?.name ?? '')

/** "I need something": one screen for one list. Search, tap to add (the quantity box is ready), keep going, then Done. */
export function Need({ placeId: given }: { placeId?: string }) {
  const places = usePlaces()
  const [picked, setPicked] = useState<string | null>(null)
  const placeId = given ?? picked ?? (places.length === 1 ? places[0].id : undefined)
  if (!placeId) {
    return (
      <>
        <Top title="I need something" sub="Which list is it for?" backLabel="Lists" onBack={() => go('')} />
        <div className="stack">
          {places.map((p) => <button key={p.id} className="card row-btn" onClick={() => setPicked(p.id)}><b>{nameOf(p)}</b></button>)}
        </div>
        {places.length === 0 && <p className="empty">Add a place in Settings first.</p>}
      </>
    )
  }
  return <AddToList placeId={placeId} fromHome={!given} />
}

function AddToList({ placeId, fromHome }: { placeId: string; fromHome: boolean }) {
  const c = useDataCtx()
  const items = useItems()
  const places = usePlaces()
  const sources = useSources()
  const open = useOpenEntries()
  const [q, setQ] = useState('')
  const [scope, setScope] = useState<'place' | 'all'>('place')
  const [justAdded, setJustAdded] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const place = places.find((p) => p.id === placeId)
  const run = async (fn: () => Promise<unknown>) => {
    try { await fn(); setError(null) } catch (e) { if (e instanceof ValidationError) setError(e.message); else throw e }
  }

  const pool = scope === 'place' ? items.filter((i) => sources.some((s) => s.item_id === i.id && s.place_id === placeId)) : items
  const sorted = [...pool].sort((a, b) => nameOf(a).localeCompare(nameOf(b), 'en'))
  const matches = q.trim() ? fuzzyFilter(sorted, nameOf, q) : sorted
  const shopFor = (itemId: string) => (sources.filter((s) => s.item_id === itemId && s.place_id === placeId).sort(byPosition)[0]?.shop_id as string) || null
  const placeName = (id: unknown) => nameOf(places.find((p) => p.id === id))

  const toggle = (itemId: string, here: { id: string } | undefined) => {
    if (here) return run(() => removeEntry(c, here.id))
    setJustAdded(itemId)
    return run(() => addEntry(c, { itemId, placeId, shopId: shopFor(itemId), quantity: '' }))
  }
  const create = () => run(async () => {
    const { itemId } = await addNewItemToList(c, { name: q, categoryId: null, placeId, shopId: null, quantity: '' })
    setJustAdded(itemId)
  })

  return (
    <>
      <Top title="I need something" sub={`For ${nameOf(place)}`} backLabel={fromHome ? 'Lists' : 'Back'} onBack={() => go(fromHome ? '' : `place/${placeId}`)} />
      {error && <div className="notice" role="alert">{error}</div>}
      <input className="search" type="search" autoFocus placeholder="Search, e.g. milk powder" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search items" />
      <div className="seg" role="group" aria-label="Where to search">
        <button className={scope === 'place' ? 'on' : ''} onClick={() => setScope('place')}>Items at {nameOf(place)}</button>
        <button className={scope === 'all' ? 'on' : ''} onClick={() => setScope('all')}>All items</button>
      </div>
      {matches.map((i) => {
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
      {q.trim() && (
        <button className="card row-btn" onClick={() => void create()}>
          <span className="grow"><b>Create "{q.trim()}"</b><span className="muted block">Not in the inventory yet. Adds it to this list.</span></span>
        </button>
      )}
      {items.length === 0 && !q.trim() && <p className="empty">No items yet. Type a name above to create one.</p>}
      <div className="bar"><button className="btn primary big" onClick={() => go(`place/${placeId}`)}>Done</button></div>
    </>
  )
}
