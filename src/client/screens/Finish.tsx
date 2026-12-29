import { useState } from 'react'
import { finishShopping } from '../data/entries'
import { useDataCtx, usePlaces } from '../data/hooks'
import { ValidationError } from '../data/ops'
import { usePlaceList, type EntryView } from '../data/placeList'
import { ago } from '../format'
import { go } from '../router'
import { Top } from '../ui'

/**
 * Finish shopping: choose what was bought (your own ticks are chosen for you, other people's are listed apart),
 * and decide what to do with what was not bought. Only what is chosen here is cleared.
 */
export function Finish({ placeId }: { placeId: string }) {
  const c = useDataCtx()
  const places = usePlaces()
  const list = usePlaceList(placeId)
  const [picked, setPicked] = useState<Set<string> | null>(null) // null until the person changes something
  const [plan, setPlan] = useState<Record<string, string>>({}) // entry id -> 'keep' | 'remove' | place id
  const [error, setError] = useState<string | null>(null)
  const place = places.find((p) => p.id === placeId)
  if (!list) return <Top title="Finish shopping" backLabel="Lists" onBack={() => go('')} />
  if (!place) return <Top title="List not found" backLabel="Lists" onBack={() => go('')} />

  const basket = list.basket
  const mine = basket.filter((e) => e.tickedById === c.userId)
  const others = basket.filter((e) => e.tickedById !== c.userId)
  const unbought = list.toBuy.flatMap((s) => s.categories.flatMap((cat) => cat.entries))
  const selected = picked ?? new Set(mine.map((e) => e.entry.id))
  const toggle = (id: string) => { const next = new Set(selected); if (next.has(id)) next.delete(id); else next.add(id); setPicked(next) }
  const chosen = basket.filter((e) => selected.has(e.entry.id))
  const boughtMine = mine.filter((e) => selected.has(e.entry.id))
  // Your own ticks that you un-select were not bought after all: they join the Not bought group.
  const leftOut = mine.filter((e) => !selected.has(e.entry.id))
  const notBought = [...unbought, ...leftOut]

  const confirm = async () => {
    try {
      await finishShopping(c, {
        clear: chosen.map((e) => e.entry.id),
        unbuy: leftOut.map((e) => e.entry.id),
        remove: notBought.filter((e) => plan[e.entry.id] === 'remove').map((e) => e.entry.id),
        move: notBought.filter((e) => plan[e.entry.id] && plan[e.entry.id] !== 'keep' && plan[e.entry.id] !== 'remove').map((e) => ({ id: e.entry.id, placeId: plan[e.entry.id], shopId: null })),
      })
      go(`place/${placeId}`)
    } catch (e) { if (e instanceof ValidationError) setError(e.message); else throw e }
  }

  const line = (e: EntryView, showWho: boolean) => (
    <label key={e.entry.id} className="check-row">
      <input type="checkbox" checked={selected.has(e.entry.id)} onChange={() => toggle(e.entry.id)} />
      <span className="grow">
        <span className="name">{e.item.name as string}{e.quantity && <span className="qty"> · {e.quantity}</span>}</span>
        {showWho && <span className="sub">{`ticked by ${e.tickedBy ?? 'Someone'}, ${ago(e.tickedAt ?? 0)}`}</span>}
      </span>
    </label>
  )

  return (
    <>
      <Top title="Finish shopping" sub={place.name as string} backLabel="Back" onBack={() => go(`place/${placeId}`)} />
      {error && <div className="notice" role="alert">{error}</div>}
      <h3 className="shop-h">Bought</h3>
      <h4 className="cat-h">Your ticks</h4>
      {boughtMine.length ? boughtMine.map((e) => line(e, false)) : <p className="empty">{mine.length ? 'Nothing chosen as bought.' : "You haven't ticked anything here."}</p>}
      {others.length > 0 && (
        <>
          <h4 className="cat-h">Ticked by other people (tap to include)</h4>
          {others.map((e) => line(e, true))}
        </>
      )}
      <h3 className="shop-h">Not bought ({notBought.length})</h3>
      {notBought.length === 0 && <p className="empty">Everything on the list was ticked.</p>}
      {notBought.map((e) => (
        <div key={e.entry.id} className="check-row col">
          {leftOut.includes(e) ? (
            <label className="check-row inner">
              <input type="checkbox" checked={false} aria-label={`Mark ${e.item.name as string} as bought`} onChange={() => toggle(e.entry.id)} />
              <span className="name">{e.item.name as string}{e.quantity && <span className="qty"> · {e.quantity}</span>}</span>
            </label>
          ) : (
            <span className="grow"><span className="name">{e.item.name as string}{e.quantity && <span className="qty"> · {e.quantity}</span>}</span></span>
          )}
          <select aria-label={`What to do with ${e.item.name as string}`} value={plan[e.entry.id] ?? 'keep'} onChange={(x) => setPlan((p) => ({ ...p, [e.entry.id]: x.target.value }))}>
            <option value="keep">Keep on this list</option>
            <option value="remove">Remove from list</option>
            {places.filter((p) => p.id !== placeId).map((p) => <option key={p.id} value={p.id}>Move to {p.name as string}</option>)}
          </select>
        </div>
      ))}
      <div className="bar">
        <button className="btn primary big" onClick={() => void confirm()}>Clear {chosen.length} bought {chosen.length === 1 ? 'item' : 'items'}</button>
      </div>
      <p className="muted">Cleared items stay in the inventory and appear under Recently bought. Anything ticked and not finished clears itself after 7 days.</p>
    </>
  )
}
