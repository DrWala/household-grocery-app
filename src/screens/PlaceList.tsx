import { useState } from 'react'
import { useApp } from '../store'
import { go } from '../router'
import { Heading, Sheet, Top } from '../ui'
import { ago, groupBy, itemOf, placeOf } from '../helpers'
import type { Entry } from '../types'

export function PlaceList({ placeId }: { placeId: string }) {
  const { d, go: act, nameOf } = useApp()
  const [open, setOpen] = useState<string | null>(null)
  const place = placeOf(d, placeId)
  if (!place) return <Top title="List not found" />
  const es = d.entries.filter((e) => e.placeId === placeId)
  const toBuy = es.filter((e) => e.status === 'to_buy')
  const basket = es.filter((e) => e.status === 'in_basket')
  const total = toBuy.length + basket.length
  const rows = toBuy.map((e) => ({ e, shopId: e.shopId, categoryId: itemOf(d, e.itemId).categoryId }))
  const groups = groupBy(rows, place, d.categories)
  const showShop = place.shops.length > 0

  const row = (e: Entry, done: boolean) => {
    const it = itemOf(d, e.itemId)
    return (
      <div key={e.id} className={'entry' + (done ? ' done' : '')}>
        <button className="tick" aria-pressed={done} onClick={() => act({ t: 'tick', id: e.id })}>
          <span className="box" aria-hidden>{done ? '✓' : ''}</span>
          <span className="grow">
            <span className="name">{it.name}{e.quantity && <span className="qty"> · {e.quantity}</span>}</span>
            {e.note && <span className="sub">{e.note}</span>}
            {it.note && <span className="sub item-note">{it.note}</span>}
            {done && <span className="sub">ticked by {nameOf(e.tickedBy)} · {ago(e.tickedAt)}{e.boughtNote ? ` · ${e.boughtNote}` : ''}</span>}
          </span>
        </button>
        <button className="btn small" onClick={() => setOpen(e.id)} aria-label={`Details for ${it.name}`}>Details</button>
      </div>
    )
  }

  return (
    <>
      <Top title={place.name} sub={`${basket.length} of ${total} done`} right={null} />
      <div className="progress" aria-hidden><i style={{ width: total ? `${(basket.length / total) * 100}%` : 0 }} /></div>
      <div className="actions">
        <button className="btn" onClick={() => go(`place/${placeId}/plan`)}>Plan</button>
        <button className="btn" onClick={() => go(`need/${placeId}`)}>Add item</button>
        <button className="btn primary" onClick={() => go(`place/${placeId}/finish`)}>Finish shopping</button>
      </div>

      {total === 0 && <p className="empty">Nothing on this list yet. Tap "Plan" or "Add item".</p>}
      {groups.map((g) => (
        <section key={g.shopId ?? 'none'}>
          {showShop && <Heading note={g.shopNote}>{g.shopName}</Heading>}
          {g.cats.map((c) => (
            <div key={c.cat}>
              {(g.cats.length > 1) && <h4 className="cat-h">{c.cat}</h4>}
              {c.rows.map((r) => row(r.e, false))}
            </div>
          ))}
        </section>
      ))}
      {basket.length > 0 && (
        <section>
          <h3 className="shop-h">In the basket</h3>
          {basket.map((e) => row(e, true))}
        </section>
      )}
      {open && <EntrySheet id={open} onClose={() => setOpen(null)} />}
    </>
  )
}

function EntrySheet({ id, onClose }: { id: string; onClose: () => void }) {
  const { d, go: act } = useApp()
  const e = d.entries.find((x) => x.id === id)!
  const it = itemOf(d, e.itemId)
  const place = placeOf(d, e.placeId)
  const [qty, setQty] = useState(e.quantity)
  const [note, setNote] = useState(e.note)
  const [bought, setBought] = useState(e.boughtNote ?? '')
  const [rest, setRest] = useState('')
  const save = () => { act({ t: 'editEntry', id, patch: { quantity: qty, note, boughtNote: bought || undefined } }); onClose() }
  return (
    <Sheet title={it.name} onClose={onClose}>
      <label>Quantity<input value={qty} onChange={(x) => setQty(x.target.value)} placeholder="e.g. 2 packs" /></label>
      <label>Note for this entry<input value={note} onChange={(x) => setNote(x.target.value)} placeholder="e.g. only if on offer" /></label>
      {e.status === 'in_basket' && (
        <>
          <label>What was actually bought<input value={bought} onChange={(x) => setBought(x.target.value)} placeholder="e.g. got Assam tea instead" /></label>
          <div className="inline">
            <input value={rest} onChange={(x) => setRest(x.target.value)} placeholder="Still needed, e.g. 1 more" aria-label="Quantity still needed" />
            <button className="btn" disabled={!rest} onClick={() => { act({ t: 'editEntry', id, patch: { boughtNote: bought || undefined } }); act({ t: 'moreNeeded', id, remaining: rest }); onClose() }}>Still need more</button>
          </div>
        </>
      )}
      <button className="btn primary" onClick={save}>Save</button>
      <div className="inline">
        <button className="btn" onClick={() => act({ t: 'shift', id, dir: -1 })}>Move up</button>
        <button className="btn" onClick={() => act({ t: 'shift', id, dir: 1 })}>Move down</button>
      </div>
      {place.shops.length > 0 && (
        <label>Move to another shop
          <select value={e.shopId ?? ''} onChange={(x) => { act({ t: 'move', id, placeId: e.placeId, shopId: x.target.value || null }); onClose() }}>
            <option value="">Any shop</option>
            {place.shops.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </label>
      )}
      <label>Move to another list
        <select value="" onChange={(x) => { act({ t: 'move', id, placeId: x.target.value, shopId: null }); onClose() }}>
          <option value="">Choose a list…</option>
          {d.places.filter((p) => p.id !== e.placeId).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </label>
      <button className="btn danger" onClick={() => { act({ t: 'remove', id }); onClose() }}>Remove from list</button>
      <p className="muted">Reordering with a drag handle comes in Phase 3. Move up and Move down will stay for accessibility.</p>
    </Sheet>
  )
}
