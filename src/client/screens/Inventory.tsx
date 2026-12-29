import { useState } from 'react'
import { fuzzyFilter } from '../../shared/fuzzy'
import type { Row } from '../../shared/sync/types'
import { useCategories, useDataCtx, useItems, usePlaces, useSources } from '../data/hooks'
import { hideItemAndRemoveEntries } from '../data/entries'
import { canHide } from '../data/guards'
import { addItem, editItem, hideItem, linkSource, unhideItem, unlinkSource } from '../data/items'
import { ValidationError } from '../data/ops'
import { Sheet, Top } from '../ui'

const name = (r: Row) => r.name as string

export function Inventory() {
  const items = useItems()
  const hiddenItems = useItems({ includeHidden: true }).filter((i) => i.hidden_at !== null)
  const ctx = useDataCtx()
  const places = usePlaces()
  const categories = useCategories()
  const sources = useSources()
  const [q, setQ] = useState('')
  const [by, setBy] = useState<'category' | 'place'>('category')
  const [edit, setEdit] = useState<string | 'new' | null>(null)

  const found = fuzzyFilter(items, name, q).sort((a, b) => (q.trim() ? 0 : name(a).localeCompare(name(b), 'en')))
  const placesOf = (itemId: string) => places.filter((p) => sources.some((s) => s.item_id === itemId && s.place_id === p.id))
  const groups = by === 'category'
    ? [...categories.map((c) => ({ key: c.id, name: name(c), items: found.filter((i) => i.category_id === c.id) })),
       { key: 'other', name: 'Other', items: found.filter((i) => !i.category_id || !categories.some((c) => c.id === i.category_id)) }]
    : places.map((p) => ({ key: p.id, name: name(p), items: found.filter((i) => sources.some((s) => s.item_id === i.id && s.place_id === p.id)) }))

  return (
    <>
      <Top title="Inventory" sub={`${items.length} ${items.length === 1 ? 'item' : 'items'}`} backLabel={null} right={<button className="btn small primary" onClick={() => setEdit('new')}>Add item</button>} />
      <input className="search" type="search" placeholder="Search the inventory" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search the inventory" />
      <div className="seg" role="group" aria-label="Browse by">
        <button className={by === 'category' ? 'on' : ''} onClick={() => setBy('category')}>By category</button>
        <button className={by === 'place' ? 'on' : ''} onClick={() => setBy('place')}>By place</button>
      </div>
      {groups.filter((g) => g.items.length).map((g) => (
        <section key={g.key}>
          <h3 className="shop-h">{g.name}</h3>
          {g.items.map((i) => (
            <button key={i.id} className="card row-btn" onClick={() => setEdit(i.id)}>
              <span className="grow"><b>{name(i)}</b>
                <span className="muted block">{placesOf(i.id).map(name).join(', ') || 'No places'}</span>
              </span>
              <span className="muted">Edit</span>
            </button>
          ))}
        </section>
      ))}
      {hiddenItems.length > 0 && (
        <section>
          <h3 className="shop-h">Hidden items</h3>
          {hiddenItems.map((i) => (
            <div key={i.id} className="card"><span>{name(i)}</span>{' '}
              <button className="btn small" aria-label={`Show ${name(i)} again`} onClick={() => void unhideItem(ctx, i.id)}>Show again</button>
            </div>
          ))}
        </section>
      )}
      {items.length === 0 && <p className="empty">No items yet. Tap Add item to start your inventory.</p>}
      {edit && <ItemSheet id={edit === 'new' ? null : edit} onClose={() => setEdit(null)} />}
    </>
  )
}

function ItemSheet({ id, onClose }: { id: string | null; onClose: () => void }) {
  const ctx = useDataCtx()
  const items = useItems({ includeHidden: true })
  const places = usePlaces()
  const categories = useCategories()
  const sources = useSources()
  const existing = id ? items.find((i) => i.id === id) : undefined
  const [nameText, setNameText] = useState<string | null>(null)
  const [noteText, setNoteText] = useState<string | null>(null)
  const [category, setCategory] = useState<string | null | undefined>(undefined)
  const [chosen, setChosen] = useState<Record<string, boolean>>({})
  const [error, setError] = useState('')
  const [hiding, setHiding] = useState<null | { blocked: string | null }>(null)

  const nameValue = nameText ?? (existing ? name(existing) : '')
  const noteValue = noteText ?? ((existing?.note as string | undefined) ?? '')
  const categoryValue = category !== undefined ? category : ((existing?.category_id as string | null | undefined) ?? null)
  const linked = (placeId: string) => (id ? sources.some((s) => s.item_id === id && s.place_id === placeId && (s.shop_id as string) === '') : false)
  const isOn = (placeId: string) => chosen[placeId] ?? linked(placeId)

  const save = async () => {
    try {
      if (!id) {
        await addItem(ctx, {
          name: nameValue, categoryId: categoryValue, note: noteValue,
          sources: places.filter((p) => isOn(p.id)).map((p) => ({ placeId: p.id, shopId: null })),
        })
      } else {
        // Only what this person changed is sent, so someone else's edit to another field is never overwritten.
        const patch: { name?: string; categoryId?: string | null; note?: string } = {}
        if (nameValue !== name(existing!)) patch.name = nameValue
        if (categoryValue !== ((existing!.category_id as string | null) ?? null)) patch.categoryId = categoryValue
        if (noteValue !== ((existing!.note as string) ?? '')) patch.note = noteValue
        if (Object.keys(patch).length) await editItem(ctx, id, patch)
        for (const p of places) {
          if (isOn(p.id) && !linked(p.id)) await linkSource(ctx, id, p.id, null)
          if (!isOn(p.id) && linked(p.id)) await unlinkSource(ctx, id, p.id, null)
        }
      }
      onClose()
    } catch (e) {
      if (e instanceof ValidationError) setError(e.message)
      else throw e
    }
  }

  return (
    <Sheet title={id ? 'Edit item' : 'New item'} onClose={onClose}>
      <label>Name<input value={nameValue} onChange={(e) => setNameText(e.target.value)} /></label>
      <label>Category
        <select value={categoryValue ?? ''} onChange={(e) => setCategory(e.target.value || null)}>
          <option value="">None</option>
          {categories.map((c) => <option key={c.id} value={c.id}>{name(c)}</option>)}
        </select>
      </label>
      <label>Item note<input value={noteValue} onChange={(e) => setNoteText(e.target.value)} placeholder="Always shown on the list" /></label>
      <h3 className="shop-h">Can be bought at</h3>
      {places.length === 0 && <p className="muted">Add a place in Settings first.</p>}
      {places.map((p) => (
        <label key={p.id} className="check-row">
          <input type="checkbox" checked={isOn(p.id)} onChange={(e) => setChosen((c) => ({ ...c, [p.id]: e.target.checked }))} />
          <span className="name">{name(p)}</span>
        </label>
      ))}
      <p className="muted">Adding a place here never puts the item on a list. Only a person does that.</p>
      {error && <p role="alert" className="error">{error}</p>}
      <button className="btn primary" onClick={() => void save()}>Save</button>
      {id && !hiding && <button className="btn danger" onClick={async () => { const r = await canHide(ctx, 'item', id); setHiding({ blocked: r.ok ? null : r.message }) }}>Hide this item</button>}
      {id && hiding && (
        <div className="notice" role="group" aria-label="Hide this item">
          {hiding.blocked
            ? <><span>{hiding.blocked}</span>
                <button className="btn small danger" onClick={async () => { await hideItemAndRemoveEntries(ctx, id); onClose() }}>Take it off the list and hide it</button></>
            : <><span>Hide {existing ? name(existing) : 'this item'}? It disappears from searches and planning, and can be shown again.</span>
                <button className="btn small danger" onClick={async () => { await hideItem(ctx, id); onClose() }}>Yes, hide it</button></>}
          <button className="btn small" onClick={() => setHiding(null)}>Cancel</button>
        </div>
      )}
    </Sheet>
  )
}
