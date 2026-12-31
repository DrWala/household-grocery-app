import { useState } from 'react'
import { CommitInput } from '../components/CommitInput'
import { useUndo } from '../components/Undo'
import { addEntry, editEntry, moveToList, removeEntry, restoreEntry } from '../data/entries'
import { useDataCtx, usePlaces, useShops } from '../data/hooks'
import { setAtHome } from '../data/items'
import { ValidationError } from '../data/ops'
import { mergeAnyShop, usePlanList, type PlanItem } from '../data/placeList'
import { ago, dateStr } from '../format'
import { Heading } from '../ui'

/**
 * Everything that can be bought at a place, grouped by shop and category, with hints (last bought, other lists,
 * "At home quantity"). Tapping an item adds it under the shop heading it is in. Opening this adds nothing by itself.
 */
export function PlanBrowse({ placeId, shopId = '', focusItem }: { placeId: string; shopId?: string; focusItem?: string | null }) {
  const c = useDataCtx()
  const place = usePlaces().find((p) => p.id === placeId)
  const allGroups = usePlanList(placeId)
  const shops = useShops(placeId)
  const picked = shops.find((s) => s.id === shopId)
  // One shop picked: its items and the Any-shop ones together, in one group.
  const groups = allGroups && shopId && picked ? mergeAnyShop(allGroups, shopId, 'items', { name: picked.name as string, note: (picked.note as string) ?? '' }) : allGroups
  const [justAdded, setJustAdded] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const undo = useUndo()
  const run = async (fn: () => Promise<unknown>) => {
    undo.clear() // any new action replaces the Undo strip
    try { await fn(); setError(null) } catch (e) { if (e instanceof ValidationError) setError(e.message); else throw e }
  }
  if (!place) return null
  const atHome = place.show_at_home === true

  const toggle = (it: PlanItem, shopId: string | null) => {
    const here = it.onThisList
    if (here?.status === 'to_buy') return run(async () => { await removeEntry(c, here.id); undo.offer(`Removed ${it.item.name as string}`, () => restoreEntry(c, here.id)) })
    // Nothing waiting (or only one already in the basket): a new entry is allowed.
    setJustAdded(it.sourceId)
    return run(() => addEntry(c, { itemId: it.item.id, placeId, shopId, quantity: '' }))
  }

  return (
    <>
      {error && <div className="notice" role="alert">{error}</div>}
      {groups?.map((g) => (
        <section key={g.shopId ?? 'none'}>
          {g.showShopName && <Heading note={g.shopNote}>{g.shopName}</Heading>}
          {g.categories.map((cat) => (
            <div key={cat.categoryId ?? 'none'}>
              {cat.showName && <h4 className="cat-h">{cat.name}</h4>}
              {cat.items.map((it) => {
                const here = it.onThisList
                const open = here?.status === 'to_buy'
                return (
                  <div key={it.sourceId} className={'plan-row' + (open ? ' on' : '')}>
                    <button className="tick" aria-pressed={open} onClick={() => void toggle(it, g.shopId)}>
                      <span className="box" aria-hidden>{open ? '✓' : ''}</span>
                      <span className="grow">
                        <span className="name">{it.item.name as string}</span>
                        {here && !open && <span className="sub">In the basket. Tap to add it again.</span>}
                        {it.onOtherList && !open && <span className="sub warn">{`Already on ${it.onOtherList.placeName} list${it.onOtherListQuantity ? ` (${it.onOtherListQuantity})` : ''}`}</span>}
                        {it.lastBought && <span className="sub">{`Last bought ${dateStr(it.lastBought.at)} at ${it.lastBought.placeName} by ${it.lastBought.person}`}</span>}
                      </span>
                    </button>
                    {it.onOtherList && !open && (
                      <button className="btn small" onClick={() => void run(() => moveToList(c, it.onOtherList!.entryId, placeId, g.shopId))}>Move it to {place.name as string}</button>
                    )}
                    {open && (
                      <CommitInput className="qty-in" autoFocus={justAdded === it.sourceId || (justAdded === null && focusItem === it.item.id)} placeholder="Quantity" aria-label={`Quantity for ${it.item.name as string}`}
                        value={String(here!.quantity ?? '')} onCommit={(text) => void run(() => editEntry(c, here!.id, { quantity: text }))} />
                    )}
                    {atHome && (
                      <label className="at-home">At home quantity
                        <CommitInput value={it.atHome} placeholder="e.g. 2 bags" onCommit={(text) => void run(() => setAtHome(c, it.item.id, text))} />
                        {it.atHomeUpdatedAt !== null && <small className="muted">{`updated ${ago(it.atHomeUpdatedAt)}`}</small>}
                      </label>
                    )}
                  </div>
                )
              })}
            </div>
          ))}
        </section>
      ))}
      {groups && groups.length === 0 && (shopId
        ? <p className="empty">Nothing is linked to {picked?.name as string} yet. Search above to add something, or choose Any shop.</p>
        : <p className="empty">No items are linked to this place yet. Search above to add one, or create it.</p>)}
      {undo.strip}
    </>
  )
}
