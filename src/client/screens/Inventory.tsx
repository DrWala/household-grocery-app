import { useEffect, useRef, useState } from 'react'
import { fuzzyFilter } from '../../shared/fuzzy'
import type { Row } from '../../shared/sync/types'
import { useAllShops, useCategories, useDataCtx, useItems, usePlaces, useSources } from '../data/hooks'
import { addEntry, hideItemAndRemoveEntries } from '../data/entries'
import { canHide } from '../data/guards'
import { addItem, editItem, hideItem, linkSource, unhideItem, unlinkSource } from '../data/items'
import { ValidationError } from '../data/ops'
import { addCategory } from '../data/places'
import { hashQuery, replace } from '../router'
import { Sheet, Top } from '../ui'

const name = (r: Row) => r.name as string

/** Where a new item starts: the name (if any), its category, and the ticked place/shop links ("placeId|shopId"). */
type Defaults = { name: string; categoryId: string | null; chosen: Record<string, boolean> }
/** Set when the form was opened from "I need something": the item goes on that list when saved, and the person goes back there. */
type Then = { placeId: string; shopId: string; back: string }

export function Inventory() {
  const items = useItems()
  const hiddenItems = useItems({ includeHidden: true }).filter((i) => i.hidden_at !== null)
  const ctx = useDataCtx()
  const places = usePlaces()
  const categories = useCategories()
  const sources = useSources()
  const [q, setQ] = useState('')
  const [by, setBy] = useState<'category' | 'place'>('category')
  // What the last new item used, so the next one starts from it.
  const [remembered, setRemembered] = useState<Defaults>({ name: '', categoryId: null, chosen: {} })
  const [sheet, setSheet] = useState<{ id: string | null; defaults: Defaults; key: number } | null>(null)
  const [then, setThen] = useState<Then | null>(null)
  useEffect(() => {
    const q = hashQuery()
    const typed = q.get('new')
    if (typed === null) return
    const placeId = q.get('place') ?? ''; const shopId = q.get('shop') ?? ''
    setThen({ placeId, shopId, back: q.get('back') ?? '' })
    // Take ?new= out of the address so the browser's Back button can never reopen this form.
    history.replaceState(null, '', '#/inventory')
    openSheet(null, { name: typed, chosen: placeId ? { [`${placeId}|${shopId}`]: true } : {} })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const openSheet = (id: string | null, over: Partial<Defaults> = {}) => setSheet((cur) => ({ id, defaults: { ...remembered, name: '', ...over }, key: (cur?.key ?? 0) + 1 }))

  const found = fuzzyFilter(items, name, q).sort((a, b) => (q.trim() ? 0 : name(a).localeCompare(name(b), 'en')))
  const placesOf = (itemId: string) => places.filter((p) => sources.some((s) => s.item_id === itemId && s.place_id === p.id))
  const groups = by === 'category'
    ? [...categories.map((c) => ({ key: c.id, name: name(c), items: found.filter((i) => i.category_id === c.id) })),
       { key: 'other', name: 'Other', items: found.filter((i) => !i.category_id || !categories.some((c) => c.id === i.category_id)) }]
    : places.map((p) => ({ key: p.id, name: name(p), items: found.filter((i) => sources.some((s) => s.item_id === i.id && s.place_id === p.id)) }))

  return (
    <>
      <Top title="Inventory" sub={`${items.length} ${items.length === 1 ? 'item' : 'items'}`} backLabel="Lists" onBack={() => replace('')} right={<button className="btn small primary" onClick={() => openSheet(null)}>Add item</button>} />
      <input className="search" type="search" placeholder="Search the inventory" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search the inventory" />
      <div className="seg" role="group" aria-label="Browse by">
        <button className={by === 'category' ? 'on' : ''} onClick={() => setBy('category')}>By category</button>
        <button className={by === 'place' ? 'on' : ''} onClick={() => setBy('place')}>By place</button>
      </div>
      {groups.filter((g) => g.items.length).map((g) => (
        <section key={g.key}>
          <div className="head-row">
            <h3 className="shop-h">{g.name}</h3>
            <button className="btn small ghost" aria-label={`Add item to ${g.name}`}
              onClick={() => openSheet(null, by === 'category' ? { categoryId: g.key === 'other' ? null : g.key } : { chosen: { [`${g.key}|`]: true } })}>+ Add</button>
          </div>
          {g.items.map((i) => (
            <button key={i.id} className="card row-btn" onClick={() => openSheet(i.id)}>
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
      {q.trim() && !items.some((i) => name(i).trim().toLowerCase() === q.trim().toLowerCase()) && (
        <button className="card row-btn" onClick={() => openSheet(null, { name: q.trim() })}>
          <span className="grow"><b>Add "{q.trim()}" as a new item</b></span>
        </button>
      )}
      {items.length === 0 && !q.trim() && <p className="empty">No items yet. Tap Add item to start your inventory.</p>}
      {sheet && <ItemSheet key={sheet.key} id={sheet.id} defaults={sheet.defaults} then={then} onClose={(added) => { setSheet(null); if (then) { setThen(null); location.replace(`#/${then.back}${added ? `${then.back.includes('?') ? '&' : '?'}added=${added}` : ''}`) } }} onOpen={(id) => openSheet(id)} onRemember={(d) => setRemembered((r) => ({ ...r, ...d }))} />}
    </>
  )
}

function ItemSheet({ id, defaults, then, onClose, onOpen, onRemember }: { id: string | null; defaults: Defaults; then: Then | null; onClose: (addedItemId?: string) => void; onOpen: (id: string) => void; onRemember: (d: Partial<Defaults>) => void }) {
  const ctx = useDataCtx()
  const items = useItems({ includeHidden: true })
  const places = usePlaces()
  const categories = useCategories()
  const sources = useSources()
  const shops = useAllShops()
  const existing = id ? items.find((i) => i.id === id) : undefined
  const [nameText, setNameText] = useState<string | null>(!id && defaults.name ? defaults.name : null)
  const [noteText, setNoteText] = useState<string | null>(null)
  const [category, setCategory] = useState<string | null | undefined>(!id ? defaults.categoryId : undefined)
  const [chosen, setChosen] = useState<Record<string, boolean>>(!id ? defaults.chosen : {})
  const [more, setMore] = useState(false)
  const [newCategory, setNewCategory] = useState<string | null>(null)
  const [justAdded, setJustAdded] = useState('')
  const nameBox = useRef<HTMLInputElement>(null)
  const [error, setError] = useState('')
  const [hiding, setHiding] = useState<null | { blocked: string | null }>(null)

  const nameValue = nameText ?? (existing ? name(existing) : '')
  const noteValue = noteText ?? ((existing?.note as string | undefined) ?? '')
  const rawCategory = category !== undefined ? category : ((existing?.category_id as string | null | undefined) ?? null)
  // A remembered or stored category that has since been deleted counts as none.
  const categoryValue = rawCategory && categories.some((c) => c.id === rawCategory) ? rawCategory : null
  // A link is a place plus a shop ('' means any shop). Keys look like "placeId|shopId".
  const keyOf = (placeId: string, shopId: string) => `${placeId}|${shopId}`
  const linked = (placeId: string, shopId = '') => (id ? sources.some((s) => s.item_id === id && s.place_id === placeId && ((s.shop_id as string) || '') === shopId) : false)
  const isOn = (placeId: string, shopId = '') => chosen[keyOf(placeId, shopId)] ?? linked(placeId, shopId)
  const links = places.flatMap((p) => ['', ...shops.filter((s) => s.place_id === p.id).map((s) => s.id)].map((shopId) => ({ placeId: p.id, shopId })))

  const ticked = links.filter((l) => isOn(l.placeId, l.shopId))
  const remember = (categoryId: string | null) => onRemember({ name: '', categoryId, chosen: Object.fromEntries(ticked.map((l) => [keyOf(l.placeId, l.shopId), true])) })
  // A category typed into "New category…" but never added is created now, so what was typed is never lost.
  const resolveCategory = async (): Promise<string | null> => {
    if (newCategory !== null && newCategory.trim()) {
      const twin = categories.find((c) => name(c).trim().toLowerCase() === newCategory.trim().toLowerCase())
      const cid = twin ? twin.id : await addCategory(ctx, newCategory)
      setCategory(cid); setNewCategory(null)
      return cid
    }
    return categoryValue
  }
  const createItem = (categoryId: string | null) => addItem(ctx, { name: nameValue, categoryId, note: noteValue, sources: ticked.map((l) => ({ placeId: l.placeId, shopId: l.shopId || null })) })

  // Save, keep the sheet open and start the next item from the same places, shops and category.
  const busy = useRef(false)
  const once = async (fn: () => Promise<void>) => { if (busy.current) return; busy.current = true; try { await fn() } finally { busy.current = false } }
  const saveAndAddAnother = () => once(async () => {
    try {
      const added = nameValue.trim()
      const cid = await resolveCategory()
      await createItem(cid)
      remember(cid)
      setNameText(''); setNoteText(''); setError(''); setJustAdded(added)
      nameBox.current?.focus()
    } catch (e) {
      if (e instanceof ValidationError) setError(e.message)
      else throw e
    }
  })

  const similar = !id && nameValue.trim().length >= 3 ? fuzzyFilter(items.filter((i) => i.hidden_at === null), name, nameValue).slice(0, 3) : []
  const showMore = !!id || more || noteValue !== ''

  const makeCategory = async () => {
    try {
      const twin = categories.find((c) => name(c).trim().toLowerCase() === (newCategory ?? '').trim().toLowerCase())
      const cid = twin ? twin.id : await addCategory(ctx, newCategory ?? '')
      setCategory(cid); setNewCategory(null); setError('')
    } catch (e) {
      if (e instanceof ValidationError) setError(e.message)
      else throw e
    }
  }

  const made = useRef<string | null>(null)
  const thenName = then ? (places.find((p) => p.id === then.placeId)?.name as string | undefined) : undefined
  const save = () => once(async () => {
    let savedId: string | undefined
    try {
      if (!id) {
        const cid = await resolveCategory()
        // If adding to the list fails after the item exists, pressing Save again reuses that item instead of making another.
        const itemId = made.current ?? await createItem(cid)
        made.current = itemId
        remember(cid)
        if (then?.placeId) await addEntry(ctx, { itemId, placeId: then.placeId, shopId: then.shopId || null, quantity: '' })
        savedId = itemId
      } else {
        const cid = await resolveCategory()
        // Only what this person changed is sent, so someone else's edit to another field is never overwritten.
        const patch: { name?: string; categoryId?: string | null; note?: string } = {}
        if (nameValue !== name(existing!)) patch.name = nameValue
        if (cid !== ((existing!.category_id as string | null) ?? null)) { patch.categoryId = cid; onRemember({ categoryId: cid }) }
        if (noteValue !== ((existing!.note as string) ?? '')) patch.note = noteValue
        if (Object.keys(patch).length) await editItem(ctx, id, patch)
        for (const l of links) {
          if (isOn(l.placeId, l.shopId) && !linked(l.placeId, l.shopId)) await linkSource(ctx, id, l.placeId, l.shopId || null)
          if (!isOn(l.placeId, l.shopId) && linked(l.placeId, l.shopId)) await unlinkSource(ctx, id, l.placeId, l.shopId || null)
        }
        if (then?.placeId) { await addEntry(ctx, { itemId: id, placeId: then.placeId, shopId: then.shopId || null, quantity: '' }); savedId = id }
      }
      onClose(savedId)
    } catch (e) {
      if (e instanceof ValidationError) setError(e.message)
      else throw e
    }
  })

  return (
    <Sheet title={id ? 'Edit item' : 'New item'} onClose={() => onClose()} dirty={id ? existing !== undefined && (nameValue !== name(existing) || noteValue !== ((existing.note as string) ?? '')) : nameValue.trim() !== '' || noteValue !== ''} actions={<>
      {!id && !then && <button className="btn primary" onClick={() => void saveAndAddAnother()}>Save and add another</button>}
      <button className={'btn' + (id || then ? ' primary' : '')} onClick={() => void save()}>{then ? `Save and add to ${thenName ? thenName + ' ' : ''}list` : 'Save'}</button>
    </>}>
      <label>Name<input ref={nameBox} autoFocus={!id} value={nameValue} onChange={(e) => setNameText(e.target.value)} /></label>
      {!id && !then && <p role="status" aria-label="Last added" className="saved added-note">{justAdded ? `Added ${justAdded}. Type the next name.` : ''}</p>}
      {similar.length > 0 && (
        <div className="notice" role="status">
          <span>Already in your inventory:</span>
          {similar.map((i) => <button key={i.id} className="btn small" aria-label={`Open ${name(i)}`} onClick={() => onOpen(i.id)}>{name(i)}</button>)}
        </div>
      )}
      <label>Category
        <select value={newCategory !== null ? '__new__' : (categoryValue ?? '')} onChange={(e) => { if (e.target.value === '__new__') setNewCategory(''); else { setNewCategory(null); setCategory(e.target.value || null) } }}>
          <option value="">None</option>
          {categories.map((c) => <option key={c.id} value={c.id}>{name(c)}</option>)}
          <option value="__new__">New category…</option>
        </select>
      </label>
      {newCategory !== null && (
        <div className="inline">
          <input autoFocus aria-label="New category name" placeholder="e.g. Chilled" value={newCategory} onChange={(e) => setNewCategory(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void makeCategory() } }} />
          <button className="btn small" onClick={() => void makeCategory()}>Add category</button>
        </div>
      )}
      <h3 className="shop-h">Can be bought at</h3>
      {places.length === 0 && <p className="muted">Add a place in Settings first.</p>}
      {places.map((p) => {
        const placeShops = shops.filter((x) => x.place_id === p.id)
        return (
          <div key={p.id} role="group" aria-label={`Bought at ${name(p)}`} className="chip-group">
            <div className="chip-place">{name(p)}</div>
            <div className="pick-chips">
              {placeShops.map((x) => (
                <label key={x.id} className="pick-chip">
                  <input type="checkbox" aria-label={`Shop: ${name(x)}`} checked={isOn(p.id, x.id)}
                    onChange={(e) => setChosen((c) => ({ ...c, ...(e.target.checked ? { [keyOf(p.id, '')]: false } : {}), [keyOf(p.id, x.id)]: e.target.checked }))} />
                  <span>{name(x)}</span>
                </label>
              ))}
              <label className="pick-chip">
                <input type="checkbox" aria-label={name(p)} checked={isOn(p.id)}
                  onChange={(e) => setChosen((c) => ({ ...c, ...(e.target.checked ? Object.fromEntries(placeShops.map((x) => [keyOf(p.id, x.id), false])) : {}), [keyOf(p.id, '')]: e.target.checked }))} />
                <span>{placeShops.length ? 'Any shop' : 'Buy here'}</span>
              </label>
            </div>
          </div>
        )
      })}
      <p className="muted">{then ? '"Any shop" means anywhere in that place.' : '"Any shop" means anywhere in that place. This never puts the item on a list.'}</p>
      {!showMore && <button className="btn ghost" onClick={() => setMore(true)}>More</button>}
      {showMore && (
        <>
          <label>Item note<input value={noteValue} onChange={(e) => setNoteText(e.target.value)} placeholder="Always shown on the list" /></label>
        </>
      )}
      {error && <p role="alert" className="error">{error}</p>}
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
