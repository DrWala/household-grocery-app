import { useApp } from '../store'
import { Heading, Top } from '../ui'
import { back } from '../router'
import { ago, dateStr, groupBy, itemOf, lastBought, placeOf } from '../helpers'

export function Plan({ placeId }: { placeId: string }) {
  const { d, go: act, nameOf } = useApp()
  const place = placeOf(d, placeId)
  const src = d.sources.filter((s) => s.placeId === placeId)
  const rows = src.map((s) => ({ s, shopId: s.shopId, categoryId: itemOf(d, s.itemId).categoryId }))
  const groups = groupBy(rows, place, d.categories)
  const open = (itemId: string) => d.entries.filter((e) => e.itemId === itemId && (e.status === 'to_buy' || e.status === 'in_basket'))

  return (
    <>
      <Top title={`Plan: ${place.name}`} sub="Tap an item to add it to this list" />
      {place.showAtHome && <p className="notice">The "At home" boxes are just your own notes on what is left in the cupboard. Nothing is calculated from them.</p>}
      {groups.map((g) => (
        <section key={g.shopId ?? 'none'}>
          {place.shops.length > 0 && <Heading note={g.shopNote}>{g.shopName}</Heading>}
          {g.cats.map((c) => (
            <div key={c.cat}>
              <h4 className="cat-h">{c.cat}</h4>
              {c.rows.map(({ s }) => {
                const it = itemOf(d, s.itemId)
                const all = open(it.id)
                const here = all.find((e) => e.placeId === placeId && e.status === 'to_buy')
                const elsewhere = all.find((e) => e.placeId !== placeId)
                const lb = lastBought(d, it.id)
                return (
                  <div key={it.id} className={'plan-row' + (here ? ' on' : '')}>
                    <button className="tick" aria-pressed={!!here}
                      onClick={() => here ? act({ t: 'remove', id: here.id }) : act({ t: 'addEntry', itemId: it.id, placeId, shopId: s.shopId, quantity: '' })}>
                      <span className="box" aria-hidden>{here ? '✓' : ''}</span>
                      <span className="grow">
                        <span className="name">{it.name}</span>
                        {elsewhere && <span className="sub warn">Already on {placeOf(d, elsewhere.placeId).name} list{elsewhere.quantity ? ` (${elsewhere.quantity})` : ''}</span>}
                        {lb && <span className="sub">Last bought {dateStr(lb.clearedAt!)} at {placeOf(d, lb.placeId).name} by {nameOf(lb.clearedBy)}</span>}
                      </span>
                    </button>
                    {here && (
                      <input className="qty-in" autoFocus value={here.quantity} placeholder="Quantity"
                        aria-label={`Quantity for ${it.name}`}
                        onChange={(x) => act({ t: 'editEntry', id: here.id, patch: { quantity: x.target.value } })} />
                    )}
                    {place.showAtHome && (
                      <label className="at-home">At home (optional note, e.g. "2 bags left")
                        <input value={it.atHome} placeholder="e.g. 2 bags"
                          onChange={(x) => act({ t: 'editItem', id: it.id, patch: { atHome: x.target.value, atHomeUpdated: Date.now() } })} />
                        {it.atHomeUpdated && <small className="muted">updated {ago(it.atHomeUpdated)}</small>}
                      </label>
                    )}
                  </div>
                )
              })}
            </div>
          ))}
        </section>
      ))}
      {src.length === 0 && <p className="empty">No items are linked to this place yet.</p>}
      <div className="bar"><button className="btn primary big" onClick={back}>Done</button></div>
    </>
  )
}
