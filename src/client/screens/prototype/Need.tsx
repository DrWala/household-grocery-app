import { useState } from 'react'
import { useApp, uid } from './store'
import { go } from './router'
import { Top } from '../../ui'
import { fuzzyFilter, itemOf, placeOf } from './helpers'

export function Need({ placeId }: { placeId?: string }) {
  const { d } = useApp()
  const [q, setQ] = useState('')
  const [itemId, setItemId] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const [scope, setScope] = useState<'place' | 'all'>(placeId ? 'place' : 'all')
  const pool = scope === 'place' && placeId
    ? d.items.filter((i) => d.sources.some((s) => s.itemId === i.id && s.placeId === placeId))
    : d.items
  const sorted = [...pool].sort((a, b) => a.name.localeCompare(b.name))
  const matches = q.trim() ? fuzzyFilter(sorted, (i) => i.name, q) : scope === 'place' ? sorted : []
  const onList = (id: string) => placeId && d.entries.some((e) => e.itemId === id && e.placeId === placeId && e.status === 'to_buy')

  if (creating) return <NewItem name={q} placeId={placeId} onDone={(id) => { setCreating(false); setItemId(id) }} onCancel={() => setCreating(false)} />
  if (itemId) return <Choose itemId={itemId} fixedPlace={placeId} onBack={() => setItemId(null)} />

  return (
    <>
      <Top title="I need something" sub={placeId ? `For ${placeOf(d, placeId).name}` : undefined} />
      <input className="search" autoFocus type="search" placeholder="Search, e.g. milk powder" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search the inventory" />
      {placeId && (
        <div className="seg" role="group" aria-label="Where to search">
          <button className={scope === 'place' ? 'on' : ''} onClick={() => setScope('place')}>Items at {placeOf(d, placeId).name}</button>
          <button className={scope === 'all' ? 'on' : ''} onClick={() => setScope('all')}>All items</button>
        </div>
      )}
      <div className="stack">
        {matches.map((i) => (
          <button key={i.id} className="card row-btn" onClick={() => setItemId(i.id)}>
            <span className="grow"><b>{i.name}</b>{onList(i.id) && <span className="warn"> · already on this list</span>}
              <span className="muted block">{d.sources.filter((s) => s.itemId === i.id).map((s) => placeOf(d, s.placeId).name).filter((v, k, a) => a.indexOf(v) === k).join(', ') || 'No places yet'}</span>
            </span>
          </button>
        ))}
        {q.trim() && (
          <button className="card row-btn" onClick={() => setCreating(true)}>
            <span className="grow"><b>Create "{q.trim()}"</b><span className="muted block">Not in the inventory yet</span></span>
          </button>
        )}
      </div>
    </>
  )
}

function Choose({ itemId, fixedPlace, onBack }: { itemId: string; fixedPlace?: string; onBack: () => void }) {
  const { d, go: act } = useApp()
  const it = itemOf(d, itemId)
  const placeIds = [...new Set(d.sources.filter((s) => s.itemId === itemId).map((s) => s.placeId))]
  const [sel, setSel] = useState<Record<string, string>>(() => {
    if (fixedPlace) return { [fixedPlace]: '' }
    return placeIds.length === 1 ? { [placeIds[0]]: '' } : {}
  })
  const [note, setNote] = useState('')
  const open = d.entries.filter((e) => e.itemId === itemId && e.status !== 'cleared' && e.status !== 'removed')
  const options = d.places.filter((p) => placeIds.includes(p.id) || sel[p.id] !== undefined)
  const chosen = Object.keys(sel)
  const exists = (pid: string) => open.find((e) => e.placeId === pid && e.status === 'to_buy')
  const elsewhere = open.filter((e) => e.status === 'to_buy' && !chosen.includes(e.placeId))

  const add = () => {
    for (const pid of chosen) {
      const ex = exists(pid)
      if (ex) act({ t: 'editEntry', id: ex.id, patch: { quantity: sel[pid] || ex.quantity } })
      else {
        const src = d.sources.find((s) => s.itemId === itemId && s.placeId === pid)
        act({ t: 'addEntry', itemId, placeId: pid, shopId: src?.shopId ?? null, quantity: sel[pid], note })
      }
    }
    go(chosen.length === 1 ? `place/${chosen[0]}` : '')
  }

  return (
    <>
      <Top title={it.name} sub="Where should it go on the list?" backLabel={null} right={<button className="btn small" onClick={onBack}>← Search</button>} />
      <div className="stack">
        {options.map((p) => {
          const ex = exists(p.id)
          const on = sel[p.id] !== undefined
          return (
            <div key={p.id} className={'card choose' + (on ? ' on' : '')}>
              <button className="tick" aria-pressed={on} onClick={() => setSel((s) => { const n = { ...s }; if (on) delete n[p.id]; else n[p.id] = ex?.quantity ?? ''; return n })}>
                <span className="box" aria-hidden>{on ? '✓' : ''}</span>
                <span className="grow"><span className="name">{p.name}</span>
                  {ex && <span className="sub warn">Already on this list{ex.quantity ? ` (${ex.quantity})` : ''}. Saving will edit that entry.</span>}
                </span>
              </button>
              {on && <input autoFocus className="qty-in" placeholder="Quantity, e.g. 2 packs" aria-label={`Quantity for ${p.name}`} value={sel[p.id]} onChange={(e) => setSel((s) => ({ ...s, [p.id]: e.target.value }))} />}
            </div>
          )
        })}
      </div>
      {elsewhere.map((e) => (
        <div key={e.id} className="notice">
          Already on {placeOf(d, e.placeId).name} list{e.quantity ? ` (${e.quantity})` : ''}.
          {chosen.length === 1 && (
            <button className="btn small" onClick={() => { act({ t: 'move', id: e.id, placeId: chosen[0], shopId: null }); go(`place/${chosen[0]}`) }}>
              Move it to {placeOf(d, chosen[0]).name}
            </button>
          )}
        </div>
      ))}
      <label>Note (optional)<input value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. only if on offer" /></label>
      <div className="bar">
        <button className="btn primary big" disabled={!chosen.length} onClick={add}>Add to {chosen.length > 1 ? `${chosen.length} lists` : 'list'}</button>
      </div>
    </>
  )
}

function NewItem({ name, placeId, onDone, onCancel }: { name: string; placeId?: string; onDone: (id: string) => void; onCancel: () => void }) {
  const { d, go: act } = useApp()
  const [n, setN] = useState(name.trim())
  const [pid, setPid] = useState(placeId ?? d.places[0]?.id ?? '')
  const [shop, setShop] = useState('')
  const [cat, setCat] = useState('')
  const place = placeOf(d, pid)
  return (
    <>
      <Top title="New item" backLabel={null} right={<button className="btn small" onClick={onCancel}>Cancel</button>} />
      <label>Name<input value={n} onChange={(e) => setN(e.target.value)} /></label>
      <label>Bought at
        <select value={pid} onChange={(e) => { setPid(e.target.value); setShop('') }}>
          {d.places.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </label>
      {place?.shops.length > 0 && (
        <label>Shop (optional)
          <select value={shop} onChange={(e) => setShop(e.target.value)}>
            <option value="">Any shop</option>
            {place.shops.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </label>
      )}
      <label>Category (optional)
        <select value={cat} onChange={(e) => setCat(e.target.value)}>
          <option value="">None</option>
          {d.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </label>
      <button className="btn primary big" disabled={!n.trim()} onClick={() => {
        const id = uid('i')
        act({ t: 'newItem', item: { id, name: n.trim(), categoryId: cat || null, note: '', atHome: '', atHomeUpdated: null }, placeId: pid, shopId: shop || null })
        onDone(id)
      }}>Create item</button>
    </>
  )
}
