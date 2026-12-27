import { useState } from 'react'
import { useApp } from '../store'
import { useSession } from '../auth/session'
import { go } from '../router'
import { Top } from '../ui'

export function Settings() {
  const { s, d, go: act } = useApp()
  const session = useSession()
  const [place, setPlace] = useState('')
  const [cat, setCat] = useState('')
  const [shop, setShop] = useState<Record<string, string>>({})
  return (
    <>
      <Top title="Household settings" backLabel={null} />
      <p className="muted">Signed in as {session.user.name}</p>
      <h3 className="shop-h">Household</h3>
      <div className="seg" role="group" aria-label="Switch household">
        {session.households.map((h) => {
          // Prototype screens still use sample data; match by name so switching feels real.
          const sample = Object.entries(s.hs).find(([, v]) => v.name === h.name)?.[0]
          return (
            <button key={h.id} className={s.hs[s.hid].name === h.name ? 'on' : ''}
              onClick={() => { if (sample) act({ t: 'household', hid: sample }); go('') }}>{h.name}</button>
          )
        })}
      </div>
      <button className="btn" onClick={() => void session.signOut()}>Sign out</button>

      <h3 className="shop-h">Places and shops</h3>
      {d.places.map((p) => (
        <div key={p.id} className="card">
          <b>{p.name}</b>
          <label className="check-row">
            <input type="checkbox" checked={p.showAtHome} onChange={(e) => act({ t: 'editPlace', id: p.id, showAtHome: e.target.checked })} />
            <span>Show "At home quantity" when planning</span>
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
