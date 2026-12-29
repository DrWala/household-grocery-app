import { useApp } from './store'
import { dateStr, itemOf, placeOf } from './helpers'
import { Top } from '../../ui'

export function Recent() {
  const { d, go: act, nameOf } = useApp()
  const cutoff = Date.now() - 60 * 24 * 60 * 60 * 1000
  const list = d.entries.filter((e) => e.status === 'cleared' && e.clearedAt! > cutoff).sort((a, b) => b.clearedAt! - a.clearedAt!)
  return (
    <>
      <Top title="Recently bought" sub="Last 60 days" backLabel={null} />
      {list.length === 0 && <p className="empty">Nothing bought recently.</p>}
      <div className="stack">
        {list.map((e) => (
          <div key={e.id} className="card row-btn">
            <span className="grow"><b>{itemOf(d, e.itemId).name}</b>{e.quantity && <span> · {e.quantity}</span>}
              <span className="muted block">{dateStr(e.clearedAt!)} · {placeOf(d, e.placeId).name} · {nameOf(e.clearedBy)}</span>
            </span>
            <button className="btn small" onClick={() => act({ t: 'putBack', id: e.id })}>Put back on list</button>
          </div>
        ))}
      </div>
    </>
  )
}
