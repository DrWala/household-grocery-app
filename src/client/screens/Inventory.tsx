import { useState } from 'react'
import { useApp } from '../store'
import { Sheet, Top } from '../ui'
import { go } from '../router'
import { placeOf } from '../helpers'

export function Inventory() {
  const { d, go: act } = useApp()
  const [q, setQ] = useState('')
  const [by, setBy] = useState<'category' | 'place'>('category')
  const [edit, setEdit] = useState<string | null>(null)
  const items = d.items.filter((i) => i.name.toLowerCase().includes(q.toLowerCase())).sort((a, b) => a.name.localeCompare(b.name))
  const groups = by === 'category'
    ? [...d.categories.map((c) => ({ name: c.name, items: items.filter((i) => i.categoryId === c.id) })), { name: 'Other', items: items.filter((i) => !i.categoryId) }]
    : d.places.map((p) => ({ name: p.name, items: items.filter((i) => d.sources.some((s) => s.itemId === i.id && s.placeId === p.id)) }))
  return (
    <>
      <Top title="Inventory" sub={`${d.items.length} items`} backLabel={null} right={<button className="btn small primary" onClick={() => go('need')}>Add item</button>} />
      <input className="search" type="search" placeholder="Search the inventory" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search the inventory" />
      <div className="seg" role="group" aria-label="Browse by">
        <button className={by === 'category' ? 'on' : ''} onClick={() => setBy('category')}>By category</button>
        <button className={by === 'place' ? 'on' : ''} onClick={() => setBy('place')}>By place</button>
      </div>
      {groups.filter((g) => g.items.length).map((g) => (
        <section key={g.name}>
          <h3 className="shop-h">{g.name}</h3>
          {g.items.map((i) => (
            <button key={i.id} className="card row-btn" onClick={() => setEdit(i.id)}>
              <span className="grow"><b>{i.name}</b>
                <span className="muted block">{[...new Set(d.sources.filter((s) => s.itemId === i.id).map((s) => placeOf(d, s.placeId).name))].join(', ') || 'No places'}</span>
              </span>
              <span className="muted">Edit</span>
            </button>
          ))}
        </section>
      ))}
      {edit && <Edit id={edit} onClose={() => setEdit(null)} act={act} />}
    </>
  )
}

function Edit({ id, onClose, act }: { id: string; onClose: () => void; act: ReturnType<typeof useApp>['go'] }) {
  const { d } = useApp()
  const it = d.items.find((i) => i.id === id)!
  return (
    <Sheet title="Edit item" onClose={onClose}>
      <label>Name<input value={it.name} onChange={(e) => act({ t: 'editItem', id, patch: { name: e.target.value } })} /></label>
      <label>Category
        <select value={it.categoryId ?? ''} onChange={(e) => act({ t: 'editItem', id, patch: { categoryId: e.target.value || null } })}>
          <option value="">None</option>
          {d.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </label>
      <label>Item note<input value={it.note} onChange={(e) => act({ t: 'editItem', id, patch: { note: e.target.value } })} placeholder="Always shown on the list" /></label>
      <h3 className="shop-h">Can be bought at</h3>
      {d.places.map((p) => (
        <label key={p.id} className="check-row">
          <input type="checkbox" checked={d.sources.some((s) => s.itemId === id && s.placeId === p.id)}
            onChange={() => act({ t: 'toggleSource', itemId: id, placeId: p.id, shopId: null })} />
          <span className="name">{p.name}</span>
        </label>
      ))}
      <p className="muted">Adding a place here never puts the item on that list. Only a person does that.</p>
      <button className="btn primary" onClick={onClose}>Done</button>
    </Sheet>
  )
}
