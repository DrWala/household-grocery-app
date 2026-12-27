import { useApp } from '../store'
import { go } from '../router'

export function Lists() {
  const { d } = useApp()
  return (
    <>
      <div className="top"><div className="top-title"><h1>Shopping lists</h1><div className="muted">{d.name}</div></div></div>
      <button className="btn primary big" onClick={() => go('need')}>I need something</button>
      <div className="stack">
        {d.places.map((p) => {
          const es = d.entries.filter((e) => e.placeId === p.id)
          const toBuy = es.filter((e) => e.status === 'to_buy').length
          const basket = es.filter((e) => e.status === 'in_basket').length
          return (
            <button key={p.id} className="card row-btn" onClick={() => go(`place/${p.id}`)}>
              <span className="grow"><b>{p.name}</b>
                <span className="muted block">{p.shops.length ? p.shops.map((s) => s.name).join(', ') : 'No separate shops'}</span>
              </span>
              <span className="count">{toBuy}<small>to buy</small></span>
              {basket > 0 && <span className="count ok">{basket}<small>in basket</small></span>}
            </button>
          )
        })}
      </div>
    </>
  )
}
