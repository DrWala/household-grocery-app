import { useState } from 'react'
import { fuzzyFilter } from '../../shared/fuzzy'
import { addEntry, addNewItemToList, editEntry, moveToList } from '../data/entries'
import { useCategories, useDataCtx, useItems, useOpenEntries, usePlaces, useShops, useSources } from '../data/hooks'
import { ValidationError } from '../data/ops'
import { byPosition } from '../data/positions'
import { go } from '../router'
import { Top } from '../ui'

const nameOf = (r: object | undefined) => String((r as { name?: unknown } | undefined)?.name ?? '')

/** "I need something": find an item (forgiving search), pick where it goes, or create it right here. */
export function Need({ placeId }: { placeId?: string }) {
  const items = useItems()
  const places = usePlaces()
  const sources = useSources()
  const open = useOpenEntries()
  const [q, setQ] = useState('')
  const [scope, setScope] = useState<'place' | 'all'>(placeId ? 'place' : 'all')
  const [itemId, setItemId] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const place = places.find((p) => p.id === placeId)

  if (creating) return <NewItem name={q} placeId={placeId} onCancel={() => setCreating(false)} />
  if (itemId) return <Choose itemId={itemId} fixedPlace={placeId} onBack={() => setItemId(null)} />

  const pool = scope === 'place' && placeId ? items.filter((i) => sources.some((s) => s.item_id === i.id && s.place_id === placeId)) : items
  const sorted = [...pool].sort((a, b) => nameOf(a).localeCompare(nameOf(b), 'en'))
  const matches = q.trim() ? fuzzyFilter(sorted, nameOf, q) : sorted
  const onThisList = (id: string) => !!placeId && open.some((e) => e.item_id === id && e.place_id === placeId && e.status === 'to_buy')
  const placesOf = (id: string) => [...new Set(sources.filter((s) => s.item_id === id).map((s) => nameOf(places.find((p) => p.id === s.place_id) ?? {})).filter(Boolean))]

  return (
    <>
      <Top title="I need something" sub={place ? `For ${nameOf(place)}` : undefined} backLabel={placeId ? 'Back' : 'Lists'} onBack={() => go(placeId ? `place/${placeId}` : '')} />
      <input className="search" type="search" autoFocus placeholder="Search, e.g. milk powder" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search items" />
      {placeId && (
        <div className="seg" role="group" aria-label="Where to search">
          <button className={scope === 'place' ? 'on' : ''} onClick={() => setScope('place')}>Items at {nameOf(place ?? {})}</button>
          <button className={scope === 'all' ? 'on' : ''} onClick={() => setScope('all')}>All items</button>
        </div>
      )}
      <div className="stack">
        {matches.map((i) => (
          <button key={i.id} className="card row-btn" onClick={() => setItemId(i.id)}>
            <span className="grow"><b>{nameOf(i)}</b>{onThisList(i.id) && <span className="warn"> · already on this list</span>}
              <span className="muted block">{placesOf(i.id).join(', ') || 'No places yet'}</span>
            </span>
          </button>
        ))}
        {q.trim() && (
          <button className="card row-btn" onClick={() => setCreating(true)}>
            <span className="grow"><b>Create "{q.trim()}"</b><span className="muted block">Not in the inventory yet</span></span>
          </button>
        )}
      </div>
      {items.length === 0 && !q.trim() && <p className="empty">No items yet. Type a name above to create one.</p>}
    </>
  )
}

function Choose({ itemId, fixedPlace, onBack }: { itemId: string; fixedPlace?: string; onBack: () => void }) {
  const c = useDataCtx()
  const items = useItems()
  const places = usePlaces()
  const sources = useSources()
  const open = useOpenEntries()
  const item = items.find((i) => i.id === itemId)
  const placeIds = [...new Set(sources.filter((s) => s.item_id === itemId).map((s) => s.place_id as string))]
  // Until the person picks something, the only possible place (or the list they came from) is chosen for them.
  const [picked, setPicked] = useState<Record<string, string> | null>(null)
  const sel = picked ?? (fixedPlace ? { [fixedPlace]: '' } : placeIds.length === 1 ? { [placeIds[0]]: '' } : {})
  const setSel = (fn: (s: Record<string, string>) => Record<string, string>) => setPicked(fn(sel))
  const [note, setNote] = useState('')
  const [error, setError] = useState<string | null>(null)
  if (!item) return <Top title="Item not found" />

  const mine = open.filter((e) => e.item_id === itemId && e.status === 'to_buy')
  const chosen = Object.keys(sel)
  const options = places.filter((p) => placeIds.includes(p.id) || sel[p.id] !== undefined)
  const existing = (pid: string) => mine.find((e) => e.place_id === pid)
  const elsewhere = mine.filter((e) => !chosen.includes(e.place_id as string))
  const shopFor = (pid: string) => (sources.filter((s) => s.item_id === itemId && s.place_id === pid).sort(byPosition)[0]?.shop_id as string) || null

  const add = async () => {
    try {
      for (const pid of chosen) {
        const ex = existing(pid)
        if (ex) await editEntry(c, ex.id, { ...(sel[pid].trim() ? { quantity: sel[pid] } : {}), ...(note.trim() ? { note } : {}) })
        else await addEntry(c, { itemId, placeId: pid, shopId: shopFor(pid), quantity: sel[pid], note })
      }
      go(chosen.length === 1 ? `place/${chosen[0]}` : '')
    } catch (e) { if (e instanceof ValidationError) setError(e.message); else throw e }
  }

  return (
    <>
      <Top title={nameOf(item)} sub="Where should it go on the list?" backLabel={null} right={<button className="btn small" onClick={onBack}>← Search</button>} />
      {error && <div className="notice" role="alert">{error}</div>}
      <div className="stack">
        {options.map((p) => {
          const ex = existing(p.id)
          const on = sel[p.id] !== undefined
          return (
            <div key={p.id} className={'card choose' + (on ? ' on' : '')}>
              <button className="tick" aria-pressed={on} onClick={() => setSel((s) => { const n = { ...s }; if (on) delete n[p.id]; else n[p.id] = ''; return n })}>
                <span className="box" aria-hidden>{on ? '✓' : ''}</span>
                <span className="grow"><span className="name">{nameOf(p)}</span>
                  {ex && <span className="sub warn">Already on this list{ex.quantity ? ` (${ex.quantity as string})` : ''}. Saving will edit that entry.</span>}
                </span>
              </button>
              {on && <input autoFocus className="qty-in" placeholder="Quantity, e.g. 2 packs" aria-label={`Quantity for ${nameOf(p)}`} value={sel[p.id]} onChange={(e) => setSel((s) => ({ ...s, [p.id]: e.target.value }))} />}
            </div>
          )
        })}
      </div>
      {elsewhere.map((e) => (
        <div key={e.id} className="notice">
          <span>Already on {nameOf(places.find((p) => p.id === e.place_id) ?? {})} list{e.quantity ? ` (${e.quantity as string})` : ''}.</span>
          {chosen.length === 1 && (
            <button className="btn small" onClick={() => void moveToList(c, e.id, chosen[0], shopFor(chosen[0])).then(() => go(`place/${chosen[0]}`)).catch((x) => { if (x instanceof ValidationError) setError(x.message); else throw x })}>
              Move it to {nameOf(places.find((p) => p.id === chosen[0]) ?? {})}
            </button>
          )}
        </div>
      ))}
      <label>Note (optional)<input value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. only if on offer" /></label>
      <div className="bar">
        <button className="btn primary big" disabled={!chosen.length} onClick={() => void add()}>Add to {chosen.length > 1 ? `${chosen.length} lists` : 'list'}</button>
      </div>
    </>
  )
}

function NewItem({ name, placeId, onCancel }: { name: string; placeId?: string; onCancel: () => void }) {
  const c = useDataCtx()
  const places = usePlaces()
  const categories = useCategories()
  const [n, setN] = useState(name.trim())
  const [pid, setPid] = useState(placeId ?? places[0]?.id ?? '')
  const [shop, setShop] = useState('')
  const [cat, setCat] = useState('')
  const [qty, setQty] = useState('')
  const [error, setError] = useState<string | null>(null)
  const shops = useShops(pid)
  const create = async () => {
    try {
      await addNewItemToList(c, { name: n, categoryId: cat || null, placeId: pid, shopId: shop || null, quantity: qty })
      go(`place/${pid}`)
    } catch (e) { if (e instanceof ValidationError) setError(e.message); else throw e }
  }
  return (
    <>
      <Top title="New item" backLabel={null} right={<button className="btn small" onClick={onCancel}>Cancel</button>} />
      {error && <div className="notice" role="alert">{error}</div>}
      <label>Name<input value={n} onChange={(e) => setN(e.target.value)} /></label>
      <label>Bought at
        <select value={pid} onChange={(e) => { setPid(e.target.value); setShop('') }}>
          {places.map((p) => <option key={p.id} value={p.id}>{nameOf(p)}</option>)}
        </select>
      </label>
      {shops.length > 0 && (
        <label>Shop (optional)
          <select value={shop} onChange={(e) => setShop(e.target.value)}>
            <option value="">Any shop</option>
            {shops.map((s) => <option key={s.id} value={s.id}>{nameOf(s)}</option>)}
          </select>
        </label>
      )}
      <label>Category (optional)
        <select value={cat} onChange={(e) => setCat(e.target.value)}>
          <option value="">None</option>
          {categories.map((x) => <option key={x.id} value={x.id}>{nameOf(x)}</option>)}
        </select>
      </label>
      <label>Quantity<input value={qty} onChange={(e) => setQty(e.target.value)} placeholder="e.g. 2 packs" /></label>
      <button className="btn primary big" disabled={!n.trim() || !pid} onClick={() => void create()}>Create and add to list</button>
    </>
  )
}
