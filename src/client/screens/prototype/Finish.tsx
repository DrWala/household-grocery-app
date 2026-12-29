import { useState } from 'react'
import { useApp } from './store'
import { go } from './router'
import { Top } from '../../ui'
import { ago, itemOf, placeOf } from './helpers'

type Plan = 'keep' | 'remove' | string // string = place id to move to

export function Finish({ placeId }: { placeId: string }) {
  const { d, s, go: act, nameOf } = useApp()
  const place = placeOf(d, placeId)
  const basket = d.entries.filter((e) => e.placeId === placeId && e.status === 'in_basket')
  const mine = basket.filter((e) => e.tickedBy === s.me)
  const others = basket.filter((e) => e.tickedBy !== s.me)
  const unbought = d.entries.filter((e) => e.placeId === placeId && e.status === 'to_buy')
  const [clear, setClear] = useState<string[]>(mine.map((e) => e.id))
  const [plan, setPlan] = useState<Record<string, Plan>>({})
  const toggle = (id: string) => setClear((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]))

  const confirm = () => {
    const rm = unbought.filter((e) => plan[e.id] === 'remove').map((e) => e.id)
    const mv = unbought.filter((e) => plan[e.id] && plan[e.id] !== 'keep' && plan[e.id] !== 'remove').map((e) => ({ id: e.id, placeId: plan[e.id] }))
    act({ t: 'finish', clear, remove: rm, move: mv })
    go('')
  }
  const line = (e: (typeof basket)[number], who: boolean) => (
    <label key={e.id} className="check-row">
      <input type="checkbox" checked={clear.includes(e.id)} onChange={() => toggle(e.id)} />
      <span className="grow">
        <span className="name">{itemOf(d, e.itemId).name}{e.quantity && <span className="qty"> · {e.quantity}</span>}</span>
        {who && <span className="sub">ticked by {nameOf(e.tickedBy)}, {ago(e.tickedAt)}</span>}
        {e.boughtNote && <span className="sub">{e.boughtNote}</span>}
      </span>
    </label>
  )

  return (
    <>
      <Top title="Finish shopping" sub={place.name} />
      <h3 className="shop-h">Bought</h3>
      <h4 className="cat-h">Your ticks (selected)</h4>
      {mine.length ? mine.map((e) => line(e, false)) : <p className="empty">You haven't ticked anything here.</p>}
      {others.length > 0 && (
        <>
          <h4 className="cat-h">Ticked by other people (not selected)</h4>
          {others.map((e) => line(e, true))}
        </>
      )}
      <h3 className="shop-h">Not bought ({unbought.length})</h3>
      {unbought.length === 0 && <p className="empty">Everything on the list was ticked.</p>}
      {unbought.map((e) => (
        <div key={e.id} className="check-row col">
          <span className="name">{itemOf(d, e.itemId).name}{e.quantity && <span className="qty"> · {e.quantity}</span>}</span>
          <select aria-label={`What to do with ${itemOf(d, e.itemId).name}`} value={plan[e.id] ?? 'keep'} onChange={(x) => setPlan((p) => ({ ...p, [e.id]: x.target.value }))}>
            <option value="keep">Keep on this list</option>
            <option value="remove">Remove from list</option>
            {d.places.filter((p) => p.id !== placeId).map((p) => <option key={p.id} value={p.id}>Move to {p.name}</option>)}
          </select>
        </div>
      ))}
      <div className="bar">
        <button className="btn primary big" onClick={confirm}>Clear {clear.length} bought {clear.length === 1 ? 'item' : 'items'}</button>
      </div>
      <p className="muted">Cleared items stay in the inventory and appear under Recently bought. Anything ticked and not finished clears itself after 7 days.</p>
    </>
  )
}
