import { useState } from 'react'
import { HandleSpacer, SortableList, SortableRow } from '../components/Sortable'
import { SwipeToRemove } from '../components/SwipeToRemove'
import { useWakeLock } from '../components/WakeLock'
import { useUndo } from '../components/Undo'
import { editEntry, moveToList, removeEntry, restoreEntry, setBoughtNote, tick, untick } from '../data/entries'
import { useDataCtx, usePlaces, useShops } from '../data/hooks'
import { ValidationError } from '../data/ops'
import { moveCategory, moveEntry, moveShop, type MoveTo } from '../data/order'
import { mergeAnyShop, usePlaceList, type CategoryGroup, type EntryView, type ShopGroup } from '../data/placeList'
import { ago } from '../format'
import { usePolling } from '../sync/usePolling'
import { Heading, Sheet, Top } from '../ui'
import { go, hashQuery, replace } from '../router'

type Where = { shopId: string | null; itemIds: string[] }

/** The shopping view of one place: tick things into the basket, change quantities, put things in a better order. */
export function PlaceList({ placeId }: { placeId: string }) {
  const c = useDataCtx()
  const places = usePlaces({ includeHidden: true })
  const shops = useShops(placeId)
  const list = usePlaceList(placeId)
  const [open, setOpen] = useState<{ view: EntryView; where: Where | null } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [shopOnly, setShopOnly] = useState<string | null>(() => hashQuery().get('shop')) // set when coming from a shop button on the Lists home
  const undo = useUndo(5, 'above-bar')
  useWakeLock()
  usePolling()

  const place = places.find((p) => p.id === placeId)
  const run = async (fn: () => Promise<unknown>) => {
    undo.clear() // a new action replaces the old Undo
    try { await fn(); setError(null) } catch (e) { if (e instanceof ValidationError) setError(e.message); else throw e }
  }
  if (!list) return <Top title={(place?.name as string) ?? 'List'} backLabel="Lists" onBack={() => go('')} />
  if (!place) return <Top title="List not found" backLabel="Lists" onBack={() => go('')} />

  const only = shopOnly && shops.some((s) => s.id === shopOnly) ? shopOnly : null
  const onlyShop = shops.find((s) => s.id === only)
  const toBuy = only ? mergeAnyShop(list.toBuy, only, 'entries', { name: onlyShop?.name as string, note: (onlyShop?.note as string) ?? '' }) : list.toBuy
  const basket = only ? list.basket.filter((e) => !e.entry.shop_id || e.entry.shop_id === only) : list.basket // Any shop counts as this shop too
  const progress = only ? { done: basket.length, total: basket.length + toBuy.reduce((n, g) => n + g.categories.reduce((m, cat) => m + cat.entries.length, 0), 0) } : list.progress
  const pickShop = (shopId: string | null) => { setShopOnly(shopId); history.replaceState(null, '', `#/place/${placeId}${shopId ? `?shop=${shopId}` : ''}`) } // the address follows, so Back and the next screens keep the choice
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
    const inner = where
      ? <SortableRow id={v.entry.id} label={name} className={cls} solo={where.itemIds.length < 2}>{(handle) => body(handle)}</SortableRow>
      : <div className={cls}>{body()}</div>
    if (done) return <div key={v.entry.id}>{inner}</div> // in the basket: untick first
    const remove = () => void run(async () => { await removeEntry(c, v.entry.id); undo.offer(`Removed ${name}`, () => restoreEntry(c, v.entry.id)) })
    return <SwipeToRemove key={v.entry.id} label={name} onRemove={remove}>{inner}</SwipeToRemove>
  }

  const moveEntryBy = (cat: CategoryGroup<EntryView>, g: ShopGroup, entryId: string, overId: string) => {
    const from = cat.entries.find((e) => e.entry.id === entryId)
    const over = cat.entries.find((e) => e.entry.id === overId)
    if (!from || !over) return
    const ids = itemIdsOf(cat)
    void run(() => moveEntry(c, placeId, g.shopId, from.item.id, ids, ids.indexOf(over.item.id)))
  }

  return (
    <>
      <Top title={place.name as string} sub={`${progress.done} of ${progress.total} done`} backLabel="Lists" onBack={() => replace('')} right={null} />
      <div className="progress" aria-hidden><i style={{ width: progress.total ? `${(progress.done / progress.total) * 100}%` : 0 }} /></div>
      <div className="actions">
        <button className="btn" onClick={() => go(`need/${placeId}${only ? `?shop=${only}` : ''}`)}>I need something</button>
      </div>
      {shops.length > 0 && (
        <div className="pickers">
          <select aria-label="Shop" value={only ?? ''} onChange={(e) => pickShop(e.target.value || null)}>
            <option value="">All shops</option>
            {shops.map((s) => <option key={s.id as string} value={s.id as string}>{s.name as string}</option>)}
          </select>
        </div>
      )}
      {error && <div className="notice" role="alert">{error}</div>}
      {progress.total === 0 && (only
        ? <p className="empty">Nothing for {onlyShop?.name as string}. Pick All shops to see the rest of the list.</p>
        : <p className="empty">Nothing on this list yet. Tap "I need something".</p>)}
      {only && toBuy.map((g) => (
        <section key={g.shopId ?? 'none'}>
          <div className="head-row"><Heading note={g.shopNote}>{g.shopName}</Heading></div>
          {g.categories.map((cat) => (
            <div key={cat.categoryId ?? 'none'}>
              {cat.showName && <h4 className="cat-h">{cat.name}</h4>}
              {cat.entries.map((e) => row(e, null))}
            </div>
          ))}
        </section>
      ))}
      {!only && (() => {
        const moveBlock = (ids: string[], id: string, overId: string, move: (id: string, idx: number) => Promise<unknown>) => {
          const idx = ids.indexOf(overId)
          if (idx >= 0) void run(() => move(id, idx))
        }
        const catBlock = (g: ShopGroup, cat: CategoryGroup<EntryView>, handle: React.ReactNode | null) => {
          const where: Where = { shopId: g.shopId, itemIds: itemIdsOf(cat) }
          return (
            <>
              {cat.showName && (
                <div className="head-row">
                  {handle}
                  <h4 className="cat-h">{cat.name}</h4>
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
                </div>
              )}
              <SortableList ids={catIds} onMove={(id, over) => moveBlock(catIds, id, over, (cid, idx) => moveCategory(c, placeId, g.shopId, cid, catIds, idx))}>
                {g.categories.map((cat) => cat.categoryId
                  ? <SortableRow key={cat.categoryId} id={cat.categoryId} label={cat.name} className="cat-block" solo={catIds.length < 2}>{(h) => catBlock(g, cat, h)}</SortableRow>
                  : <div key="none">{catBlock(g, cat, <HandleSpacer />)}</div>)}
              </SortableList>
            </>
          )
        }
        return (
          <SortableList ids={shopIds} onMove={(id, over) => moveBlock(shopIds, id, over, (sid, idx) => moveShop(c, placeId, sid, shopIds, idx))}>
            {toBuy.map((g) => g.shopId
              ? <SortableRow key={g.shopId} id={g.shopId} label={g.shopName} className="shop-section" solo={shopIds.length < 2}>{(h) => <section>{shopBlock(g, h)}</section>}</SortableRow>
              : <section key="none">{shopBlock(g, <HandleSpacer />)}</section>)}
          </SortableList>
        )
      })()}

      {basket.length > 0 && (
        <section>
          <h3 className="shop-h">In the basket</h3>
          {basket.map((e) => row(e, null))}
        </section>
      )}
      {undo.strip}
      <div className="bar"><button className={'btn big' + (progress.done > 0 ? ' primary' : '')} onClick={() => go(`place/${placeId}/finish${only ? `?shop=${only}` : ''}`)}>Finish shopping</button></div>
      {open && (
        <EntrySheet
          view={open.view} where={open.where} shops={shops.map((s) => ({ id: s.id, name: s.name as string }))}
          others={places.filter((p) => p.id !== placeId && p.hidden_at === null).map((p) => ({ id: p.id, name: p.name as string }))}
          onClose={() => setOpen(null)} run={run} onRemoved={(label, id) => undo.offer(`Removed ${label}`, () => restoreEntry(c, id))}
          move={(to) => open.where ? moveEntry(c, placeId, open.where.shopId, open.view.item.id, open.where.itemIds, to) : Promise.resolve()}
        />
      )}
    </>
  )
}

function EntrySheet({ view, where, shops, others, onClose, run, move, onRemoved }: {
  view: EntryView; where: Where | null; shops: Array<{ id: string; name: string }>; others: Array<{ id: string; name: string }>
  onClose: () => void; run: (fn: () => Promise<unknown>) => Promise<void>; move: (to: MoveTo) => Promise<unknown>; onRemoved: (label: string, entryId: string) => void
}) {
  const c = useDataCtx()
  const e = view.entry
  const inBasket = e.status === 'in_basket'
  const [qty, setQty] = useState(view.quantity)
  const [note, setNote] = useState(view.note)
  const [bought, setBought] = useState('')
  const saveEdits = async () => {
    const patch = { ...(qty !== view.quantity ? { quantity: qty } : {}), ...(note !== view.note ? { note } : {}) }
    if (Object.keys(patch).length) await editEntry(c, e.id, patch)
    if (inBasket && bought) await setBoughtNote(c, e.id, bought)
  }
  const done = (fn: () => Promise<unknown>) => void run(async () => { await fn(); onClose() })
  // Moving must not throw away what was just typed, so edits are saved first.
  const doneKeepingEdits = (fn: () => Promise<unknown>) => done(async () => { await saveEdits(); await fn() })
  const save = () => done(saveEdits)
  return (
    <Sheet title={view.item.name as string} onClose={onClose} dirty={qty !== view.quantity || note !== view.note || bought !== ''} actions={<button className="btn primary" onClick={save}>Save</button>}>
      <label>Quantity<input value={qty} onChange={(x) => setQty(x.target.value)} placeholder="e.g. 2 packs" /></label>
      <label>Note for this entry<input value={note} onChange={(x) => setNote(x.target.value)} placeholder="e.g. only if on offer" /></label>
      {inBasket && <label>What was actually bought<input value={bought} onChange={(x) => setBought(x.target.value)} placeholder="e.g. got Assam tea instead" /></label>}
      {where && (
        <div className="inline">
          <button className="btn" onClick={() => void run(() => move('up'))}>Move up</button>
          <button className="btn" onClick={() => void run(() => move('down'))}>Move down</button>
        </div>
      )}
      {where && shops.length > 0 && (
        <label>Move to another shop
          <select value={(e.shop_id as string) || ''} onChange={(x) => { const to = x.target.value || null; doneKeepingEdits(() => moveToList(c, e.id, e.place_id as string, to)) }}>
            <option value="">Any shop</option>
            {shops.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </label>
      )}
      {where && others.length > 0 && (
        <label>Move to another list
          <select value="" onChange={(x) => { const to = x.target.value; doneKeepingEdits(() => moveToList(c, e.id, to, null)) }}>
            <option value="">Choose a list…</option>
            {others.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
      )}
      <button className="btn danger" onClick={() => done(async () => { await removeEntry(c, e.id); onRemoved(view.item.name as string, e.id) })}>Remove from list</button>
    </Sheet>
  )
}
