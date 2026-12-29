import { useState } from 'react'
import { SortableList, SortableRow } from '../components/Sortable'
import { useWakeLock } from '../components/WakeLock'
import { editEntry, moveToList, removeEntry, setBoughtNote, stillNeedMore, tick, untick } from '../data/entries'
import { useDataCtx, usePlaces, useShops } from '../data/hooks'
import { ValidationError } from '../data/ops'
import { moveCategory, moveEntry, moveShop, type MoveTo } from '../data/order'
import { usePlaceList, type CategoryGroup, type EntryView, type ShopGroup } from '../data/placeList'
import { ago } from '../format'
import { usePolling } from '../sync/usePolling'
import { Heading, Sheet, Top } from '../ui'
import { go } from '../router'

type Where = { shopId: string | null; itemIds: string[] }

/** The shopping view of one place: tick things into the basket, change quantities, put things in a better order. */
export function PlaceList({ placeId }: { placeId: string }) {
  const c = useDataCtx()
  const places = usePlaces({ includeHidden: true })
  const shops = useShops(placeId)
  const list = usePlaceList(placeId)
  const [open, setOpen] = useState<{ view: EntryView; where: Where | null } | null>(null)
  const [error, setError] = useState<string | null>(null)
  useWakeLock()
  usePolling()

  const place = places.find((p) => p.id === placeId)
  const run = async (fn: () => Promise<unknown>) => {
    try { await fn(); setError(null) } catch (e) { if (e instanceof ValidationError) setError(e.message); else throw e }
  }
  if (!list) return <Top title={(place?.name as string) ?? 'List'} backLabel="Lists" onBack={() => go('')} />
  if (!place) return <Top title="List not found" backLabel="Lists" onBack={() => go('')} />

  const { toBuy, basket, progress } = list
  const shopIds = toBuy.map((g) => g.shopId).filter((x): x is string => !!x)
  const itemIdsOf = (cat: CategoryGroup<EntryView>) => [...new Set(cat.entries.map((e) => e.item.id))]

  const row = (v: EntryView, where: Where | null) => {
    const done = v.entry.status === 'in_basket'
    const name = v.item.name as string
    const body = (handle?: React.ReactNode) => (
      <>
        {handle}
        <button className="tick" aria-pressed={done} onClick={() => void run(() => (done ? untick(c, v.entry.id) : tick(c, v.entry.id)))}>
          <span className="box" aria-hidden>{done ? '✓' : ''}</span>
          <span className="grow">
            <span className="name">{name}{v.quantity && <span className="qty"> · {v.quantity}</span>}{v.itemHidden && ' (hidden item)'}</span>
            {v.note && <span className="sub">{v.note}</span>}
            {v.itemNote && <span className="sub item-note">{v.itemNote}</span>}
            {done && <span className="sub">{`ticked by ${v.tickedBy ?? 'Someone'} · ${ago(v.tickedAt ?? 0)}`}</span>}
          </span>
        </button>
        <button className="btn small" onClick={() => setOpen({ view: v, where })} aria-label={`Details for ${name}`}>Edit</button>
      </>
    )
    const cls = 'entry' + (done ? ' done' : '') + (v.itemHidden ? ' hidden-item' : '')
    if (where) return <SortableRow key={v.entry.id} id={v.entry.id} label={name} className={cls}>{(handle) => body(handle)}</SortableRow>
    return <div key={v.entry.id} className={cls}>{body()}</div>
  }

  const moveEntryBy = (cat: CategoryGroup<EntryView>, g: ShopGroup, entryId: string, overId: string) => {
    const from = cat.entries.find((e) => e.entry.id === entryId)
    const over = cat.entries.find((e) => e.entry.id === overId)
    if (!from || !over) return
    const ids = itemIdsOf(cat)
    void run(() => moveEntry(c, placeId, g.shopId, from.item.id, ids, ids.indexOf(over.item.id)))
  }

  const arrows = (label: string, move: (to: MoveTo) => Promise<unknown>) => (
    <span className="head-arrows">
      <button className="btn small" aria-label={`Move ${label} up`} onClick={() => void run(() => move('up'))}>↑</button>
      <button className="btn small" aria-label={`Move ${label} down`} onClick={() => void run(() => move('down'))}>↓</button>
    </span>
  )

  return (
    <>
      <Top title={place.name as string} sub={`${progress.done} of ${progress.total} done`} backLabel="Lists" onBack={() => go('')} right={null} />
      <div className="progress" aria-hidden><i style={{ width: progress.total ? `${(progress.done / progress.total) * 100}%` : 0 }} /></div>
      <div className="actions">
        <button className="btn" onClick={() => go(`place/${placeId}/plan`)}>Plan</button>
        <button className="btn" onClick={() => go(`need/${placeId}`)}>I need something</button>
        <button className="btn primary" onClick={() => go(`place/${placeId}/finish`)}>Finish shopping</button>
      </div>
      {error && <div className="notice" role="alert">{error}</div>}
      {progress.total === 0 && <p className="empty">Nothing on this list yet. Tap "Plan" or "I need something".</p>}
      {(() => {
        const moveBlock = (ids: string[], id: string, overId: string, move: (id: string, idx: number) => Promise<unknown>) => {
          const idx = ids.indexOf(overId)
          if (idx >= 0) void run(() => move(id, idx))
        }
        const catBlock = (g: ShopGroup, cat: CategoryGroup<EntryView>, catIds: string[], handle: React.ReactNode | null) => {
          const where: Where = { shopId: g.shopId, itemIds: itemIdsOf(cat) }
          return (
            <>
              {cat.showName && (
                <div className="head-row">
                  {handle}
                  <h4 className="cat-h">{cat.name}</h4>
                  {cat.categoryId && arrows(cat.name, (to) => moveCategory(c, placeId, g.shopId, cat.categoryId!, catIds, to))}
                </div>
              )}
              <SortableList ids={cat.entries.map((e) => e.entry.id)} onMove={(id, over) => moveEntryBy(cat, g, id, over)}>{cat.entries.map((e) => row(e, where))}</SortableList>
            </>
          )
        }
        const shopBlock = (g: ShopGroup, handle: React.ReactNode | null) => {
          const catIds = g.categories.filter((x) => x.categoryId).map((x) => x.categoryId!)
          return (
            <>
              {g.showShopName && (
                <div className="head-row">
                  {handle}
                  <Heading note={g.shopNote}>{g.shopName}</Heading>
                  {g.shopId && arrows(g.shopName, (to) => moveShop(c, placeId, g.shopId!, shopIds, to))}
                </div>
              )}
              <SortableList ids={catIds} onMove={(id, over) => moveBlock(catIds, id, over, (cid, idx) => moveCategory(c, placeId, g.shopId, cid, catIds, idx))}>
                {g.categories.map((cat) => cat.categoryId
                  ? <SortableRow key={cat.categoryId} id={cat.categoryId} label={cat.name} className="cat-block">{(h) => catBlock(g, cat, catIds, h)}</SortableRow>
                  : <div key="none">{catBlock(g, cat, catIds, null)}</div>)}
              </SortableList>
            </>
          )
        }
        return (
          <SortableList ids={shopIds} onMove={(id, over) => moveBlock(shopIds, id, over, (sid, idx) => moveShop(c, placeId, sid, shopIds, idx))}>
            {toBuy.map((g) => g.shopId
              ? <SortableRow key={g.shopId} id={g.shopId} label={g.shopName} className="shop-section">{(h) => <section>{shopBlock(g, h)}</section>}</SortableRow>
              : <section key="none">{shopBlock(g, null)}</section>)}
          </SortableList>
        )
      })()}

      {basket.length > 0 && (
        <section>
          <h3 className="shop-h">In the basket</h3>
          {basket.map((e) => row(e, null))}
        </section>
      )}
      {open && (
        <EntrySheet
          view={open.view} where={open.where} shops={shops.map((s) => ({ id: s.id, name: s.name as string }))}
          others={places.filter((p) => p.id !== placeId && p.hidden_at === null).map((p) => ({ id: p.id, name: p.name as string }))}
          onClose={() => setOpen(null)} run={run}
          move={(to) => open.where ? moveEntry(c, placeId, open.where.shopId, open.view.item.id, open.where.itemIds, to) : Promise.resolve()}
        />
      )}
    </>
  )
}

function EntrySheet({ view, where, shops, others, onClose, run, move }: {
  view: EntryView; where: Where | null; shops: Array<{ id: string; name: string }>; others: Array<{ id: string; name: string }>
  onClose: () => void; run: (fn: () => Promise<unknown>) => Promise<void>; move: (to: MoveTo) => Promise<unknown>
}) {
  const c = useDataCtx()
  const e = view.entry
  const inBasket = e.status === 'in_basket'
  const [qty, setQty] = useState(view.quantity)
  const [note, setNote] = useState(view.note)
  const [bought, setBought] = useState('')
  const [rest, setRest] = useState('')
  const done = (fn: () => Promise<unknown>) => void run(async () => { await fn(); onClose() })
  const save = () => done(async () => {
    await editEntry(c, e.id, { ...(qty !== view.quantity ? { quantity: qty } : {}), ...(note !== view.note ? { note } : {}) })
    if (inBasket && bought) await setBoughtNote(c, e.id, bought)
  })
  return (
    <Sheet title={view.item.name as string} onClose={onClose}>
      <label>Quantity<input value={qty} onChange={(x) => setQty(x.target.value)} placeholder="e.g. 2 packs" /></label>
      <label>Note for this entry<input value={note} onChange={(x) => setNote(x.target.value)} placeholder="e.g. only if on offer" /></label>
      {inBasket && <label>What was actually bought<input value={bought} onChange={(x) => setBought(x.target.value)} placeholder="e.g. got Assam tea instead" /></label>}
      <div className="inline">
        <input value={rest} onChange={(x) => setRest(x.target.value)} placeholder="Still needed, e.g. 1 more" aria-label="Quantity still needed" />
        <button className="btn" disabled={!rest.trim()} onClick={() => done(() => stillNeedMore(c, e.id, rest))}>Still need more</button>
      </div>
      <button className="btn primary" onClick={save}>Save</button>
      {where && (
        <div className="inline">
          <button className="btn" onClick={() => void run(() => move('up'))}>Move up</button>
          <button className="btn" onClick={() => void run(() => move('down'))}>Move down</button>
        </div>
      )}
      {where && shops.length > 0 && (
        <label>Move to another shop
          <select value={(e.shop_id as string) || ''} onChange={(x) => done(() => moveToList(c, e.id, e.place_id as string, x.target.value || null))}>
            <option value="">Any shop</option>
            {shops.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </label>
      )}
      {where && others.length > 0 && (
        <label>Move to another list
          <select value="" onChange={(x) => done(() => moveToList(c, e.id, x.target.value, null))}>
            <option value="">Choose a list…</option>
            {others.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
      )}
      <button className="btn danger" onClick={() => done(() => removeEntry(c, e.id))}>Remove from list</button>
    </Sheet>
  )
}
