import { useState } from 'react'
import { CommitInput } from '../components/CommitInput'
import { addEntry, editEntry, removeEntry } from '../data/entries'
import { useDataCtx, usePlaces } from '../data/hooks'
import { setAtHome } from '../data/items'
import { ValidationError } from '../data/ops'
import { usePlanList, type PlanItem } from '../data/placeList'
import { ago, dateStr } from '../format'
import { go } from '../router'
import { Heading, Top } from '../ui'

/** Walk through everything bought at a place and tap what is needed. Opening this adds nothing by itself. */
export function Plan({ placeId }: { placeId: string }) {
  const c = useDataCtx()
  const place = usePlaces().find((p) => p.id === placeId)
  const groups = usePlanList(placeId)
  const [justAdded, setJustAdded] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const run = async (fn: () => Promise<unknown>) => {
    try { await fn(); setError(null) } catch (e) { if (e instanceof ValidationError) setError(e.message); else throw e }
  }
  if (!place) return <Top title="List not found" backLabel="Lists" onBack={() => go('')} />
  const atHome = place.show_at_home === true

  const toggle = (it: PlanItem, shopId: string | null) => {
    const here = it.onThisList
    if (here?.status === 'to_buy') return run(() => removeEntry(c, here.id))
    if (here) return Promise.resolve() // already in the basket: leave it to the list screen
    setJustAdded(it.item.id)
    return run(() => addEntry(c, { itemId: it.item.id, placeId, shopId, quantity: '' }))
  }

  return (
    <>
      <Top title={`Plan: ${place.name as string}`} sub="Tap an item to add it to this list" backLabel="Back" onBack={() => go(`place/${placeId}`)} />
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
                  <div key={it.sourceId} className={'plan-row' + (here ? ' on' : '')}>
                    <button className="tick" aria-pressed={!!here} onClick={() => void toggle(it, g.shopId)}>
                      <span className="box" aria-hidden>{here ? '✓' : ''}</span>
                      <span className="grow">
                        <span className="name">{it.item.name as string}</span>
                        {here && !open && <span className="sub">In the basket</span>}
                        {it.onOtherList && <span className="sub warn">{`Already on ${it.onOtherList.placeName} list${it.onOtherListQuantity ? ` (${it.onOtherListQuantity})` : ''}`}</span>}
                        {it.lastBought && <span className="sub">{`Last bought ${dateStr(it.lastBought.at)} at ${it.lastBought.placeName} by ${it.lastBought.person}`}</span>}
                      </span>
                    </button>
                    {open && (
                      <CommitInput className="qty-in" autoFocus={justAdded === it.item.id} placeholder="Quantity" aria-label={`Quantity for ${it.item.name as string}`}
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
      {groups && groups.length === 0 && <p className="empty">No items are linked to this place yet.</p>}
      <div className="bar"><button className="btn primary big" onClick={() => go(`place/${placeId}`)}>Done</button></div>
    </>
  )
}
