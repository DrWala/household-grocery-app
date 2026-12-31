import { useRef, useState } from 'react'
import { finishShopping } from '../data/entries'
import { useDataCtx, usePlaces, useShops } from '../data/hooks'
import { ValidationError } from '../data/ops'
import { usePlaceList, type EntryView } from '../data/placeList'
import { ago } from '../format'
import { go, hashQuery, replace } from '../router'
import { Top } from '../ui'

/**
 * Finish shopping: choose what was bought (your own ticks are chosen for you, other people's are listed apart).
 * Only what is chosen here is cleared. Everything not bought stays on the list.
 */
export function Finish({ placeId }: { placeId: string }) {
  const c = useDataCtx()
  const places = usePlaces()
  const hasShops = useShops(placeId).length > 0
  const list = usePlaceList(placeId)
  const [picked, setPicked] = useState<Set<string> | null>(null) // null until the person changes something
  // The ticks that were in the basket when this screen opened. A tick that arrives later (say from your other phone) is not part of these choices and is left alone.
  const seen = useRef<Set<string> | null>(null)
  const [error, setError] = useState<string | null>(null)
  const place = places.find((p) => p.id === placeId)
  if (!list) return <Top title="Finish shopping" backLabel="Lists" onBack={() => go('')} />
  if (!place) return <Top title="List not found" backLabel="Lists" onBack={() => go('')} />

  const alsoTicked = (e: EntryView) => (e.tickers ?? []).filter((t) => t.id !== c.userId).map((t) => t.name).join(' and ')
  const basket = list.basket
  const mine = basket.filter((e) => e.tickedById === c.userId)
  const others = basket.filter((e) => e.tickedById !== c.userId)
  const unbought = list.toBuy.flatMap((s) => s.categories.flatMap((cat) => cat.entries))
  if (seen.current === null) seen.current = new Set(basket.map((e) => e.entry.id))
  const known = seen.current
  const selected = picked ?? new Set(mine.filter((e) => known.has(e.entry.id)).map((e) => e.entry.id))
  const toggle = (id: string) => { const next = new Set(selected); if (next.has(id)) next.delete(id); else next.add(id); setPicked(next) }
  const chosen = basket.filter((e) => known.has(e.entry.id) && selected.has(e.entry.id))
  // Your own ticks that you un-select were not bought after all: they stay where they are, marked as staying on the list.
  const leftOut = mine.filter((e) => known.has(e.entry.id) && !selected.has(e.entry.id))
  const goBack = leftOut.filter((e) => !alsoTicked(e)) // the ones that really return to the list

  const shopFilter = hashQuery().get('shop')
  const listPath = `place/${placeId}${shopFilter ? `?shop=${shopFilter}` : ''}` // back to the list as it was, shop view and all

  const confirm = async () => {
    try {
      await finishShopping(c, {
        clear: chosen.map((e) => e.entry.id),
        unbuy: leftOut.map((e) => e.entry.id),
        remove: [],
        move: [],
      })
      replace(listPath)
    } catch (e) { if (e instanceof ValidationError) setError(e.message); else throw e }
  }

  const line = (e: EntryView, showWho: boolean) => (
    <label key={e.entry.id} className={'check-row' + (selected.has(e.entry.id) ? '' : ' off')}>
      <input type="checkbox" checked={selected.has(e.entry.id)} onChange={() => toggle(e.entry.id)} />
      <span className="grow">
        <span className="name">{e.item.name as string}{e.quantity && <span className="qty"> · {e.quantity}</span>}</span>
        {showWho && <span className="sub">{`ticked by ${e.tickedBy ?? 'Someone'}, ${ago(e.tickedAt ?? 0)}`}</span>}
        {!showWho && !selected.has(e.entry.id) && <span className="sub">{alsoTicked(e) ? `Stays in the basket: ${alsoTicked(e)} also ticked it` : 'Stays on the list'}</span>}
      </span>
    </label>
  )

  return (
    <>
      <Top title="Finish shopping" sub={hasShops ? `${place.name as string} · all shops` : (place.name as string)} backLabel="Back" onBack={() => replace(listPath)} />
      {error && <div className="notice" role="alert">{error}</div>}
      <h3 className="shop-h">Bought</h3>
      <h4 className="cat-h">Your ticks</h4>
      {mine.length ? mine.map((e) => line(e, false)) : <p className="empty">You haven't ticked anything here.</p>}
      {others.length > 0 && (
        <>
          <h4 className="cat-h">Ticked by other people (tap to include)</h4>
          {others.map((e) => line(e, true))}
        </>
      )}
      <h3 className="shop-h">Not bought ({unbought.length})</h3>
      {unbought.length === 0 && <p className="empty">Everything on the list was ticked.</p>}
      {unbought.map((e) => (
        <div key={e.entry.id} className="check-row plain">
          <span className="grow"><span className="name">{e.item.name as string}{e.quantity && <span className="qty"> · {e.quantity}</span>}</span></span>
        </div>
      ))}
      {unbought.length > 0 && <p className="muted">These stay on the list.</p>}
      <div className="bar">
        <button className="btn primary big" onClick={() => void (chosen.length || leftOut.length ? confirm() : replace(listPath))}>{chosen.length ? `Clear ${chosen.length} bought ${chosen.length === 1 ? 'item' : 'items'}` : goBack.length ? `Put ${goBack.length} back on the list` : 'Done'}</button>
      </div>
      <p className="muted">Cleared items stay in the inventory and appear under Recently bought. Anything ticked and not finished clears itself after 7 days.</p>
    </>
  )
}
