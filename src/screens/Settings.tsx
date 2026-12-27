import { useState } from 'react'
import { useApp } from '../store'
import { go } from '../router'
import { Top } from '../ui'

export function Settings() {
  const { s, d, go: act } = useApp()
  const [place, setPlace] = useState('')
  const [cat, setCat] = useState('')
  const [shop, setShop] = useState<Record<string, string>>({})
  return (
    <>
      <Top title="Household settings" backLabel={null} />
      <h3 className="shop-h">Household</h3>
      <div className="seg" role="group" aria-label="Switch household">
        {Object.entries(s.hs).map(([id, h]) => (
          <button key={id} className={s.hid === id ? 'on' : ''} onClick={() => { act({ t: 'household', hid: id }); go('') }}>{h.name}</button>
        ))}
      </div>

      <h3 className="shop-h">Places and shops</h3>
      {d.places.map((p) => (
        <div key={p.id} className="card">
          <b>{p.name}</b>
          <label className="check-row">
            <input type="checkbox" checked={p.showAtHome} onChange={(e) => act({ t: 'editPlace', id: p.id, showAtHome: e.target.checked })} />
            <span>Show an "At home" note box when planning<small className="muted block">A free-text note per item, such as "2 bags left". Handy before a big trip like India.</small></span>
          </label>
          {p.shops.map((sh) => <div key={sh.id} className="muted">Shop: {sh.name}{sh.note && ` (${sh.note})`}</div>)}
          <div className="inline">
            <input placeholder="New shop name" aria-label={`New shop in ${p.name}`} value={shop[p.id] ?? ''} onChange={(e) => setShop((x) => ({ ...x, [p.id]: e.target.value }))} />
            <button className="btn small" disabled={!(shop[p.id] ?? '').trim()} onClick={() => { act({ t: 'addShop', placeId: p.id, name: shop[p.id].trim(), note: '' }); setShop((x) => ({ ...x, [p.id]: '' })) }}>Add shop</button>
          </div>
        </div>
      ))}
      <div className="inline">
        <input placeholder="New place, e.g. Costco" aria-label="New place name" value={place} onChange={(e) => setPlace(e.target.value)} />
        <button className="btn small" disabled={!place.trim()} onClick={() => { act({ t: 'addPlace', name: place.trim() }); setPlace('') }}>Add place</button>
      </div>

      <h3 className="shop-h">Categories</h3>
      <div className="chips">{d.categories.map((c) => <span key={c.id} className="chip">{c.name}</span>)}</div>
      <div className="inline">
        <input placeholder="New category" aria-label="New category name" value={cat} onChange={(e) => setCat(e.target.value)} />
        <button className="btn small" disabled={!cat.trim()} onClick={() => { act({ t: 'addCategory', name: cat.trim() }); setCat('') }}>Add category</button>
      </div>

      <h3 className="shop-h">More</h3>
      <button className="card row-btn" onClick={() => alert('CSV import arrives in Phase 5.')}><span className="grow"><b>Import from CSV</b><span className="muted block">Coming in Phase 5</span></span></button>
      <button className="card row-btn" onClick={() => go('diagnostics')}><span className="grow"><b>Diagnostics</b><span className="muted block">Build, sync and error details</span></span></button>
    </>
  )
}
