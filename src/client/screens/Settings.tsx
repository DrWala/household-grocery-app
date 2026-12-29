import { useState } from 'react'
import { useSession } from '../auth/session'
import { CommitInput } from '../components/CommitInput'
import { InlineRename } from '../components/InlineRename'
import { addCategory, addPlace, addShop, editShop, hidePlace, hideShop, renameCategory, renamePlace, setShowAtHome, unhidePlace, unhideShop, ValidationError } from '../data/places'
import { useCategories, useDataCtx, usePlaces, useShops } from '../data/hooks'
import type { Row } from '../../shared/sync/types'
import { go } from '../router'
import { Top } from '../ui'

/** Runs an edit; a ValidationError becomes a message next to the field, anything else is a real problem. */
function useAttempt() {
  const [error, setError] = useState('')
  const attempt = async (fn: () => Promise<unknown>) => {
    try { await fn(); setError(''); return true } catch (e) {
      if (e instanceof ValidationError) { setError(e.message); return false }
      throw e
    }
  }
  return { error, attempt }
}

function PlaceCard({ place }: { place: Row }) {
  const ctx = useDataCtx()
  const shops = useShops(place.id as string, { includeHidden: true })
  const [shop, setShop] = useState('')
  const { error, attempt } = useAttempt()
  const name = place.name as string
  return (
    <div className="card">
      <InlineRename label={name} value={name} onSave={(text) => renamePlace(ctx, place.id, text)} />
      <label className="check-row">
        <input type="checkbox" checked={Boolean(place.show_at_home)} onChange={(e) => void setShowAtHome(ctx, place.id, e.target.checked)} />
        <span>Show "At home quantity" when planning</span>
      </label>
      {shops.filter((sh) => sh.hidden_at === null).map((sh) => (
        <div key={sh.id} className="muted">
          <InlineRename label={`shop ${sh.name as string}`} value={sh.name as string} onSave={(text) => editShop(ctx, sh.id, { name: text })} />
          {' '}
          <CommitInput value={(sh.note as string) ?? ''} placeholder="Note, e.g. use the blue card" aria-label={`Note for shop ${sh.name as string}`}
            onCommit={(text) => void attempt(() => editShop(ctx, sh.id, { note: text }))} />
          <button className="btn small ghost" aria-label={`Hide shop ${sh.name as string}`} onClick={() => void attempt(() => hideShop(ctx, sh.id))}>Hide</button>
        </div>
      ))}
      {shops.filter((sh) => sh.hidden_at !== null).map((sh) => (
        <div key={sh.id} className="muted">Hidden shop: {sh.name as string}{' '}
          <button className="btn small ghost" aria-label={`Show shop ${sh.name as string} again`} onClick={() => void unhideShop(ctx, sh.id)}>Show again</button>
        </div>
      ))}
      <div className="inline">
        <input placeholder="New shop name" aria-label={`New shop in ${name}`} value={shop} onChange={(e) => setShop(e.target.value)} />
        <button className="btn small" onClick={async () => { if (await attempt(() => addShop(ctx, place.id, shop, ''))) setShop('') }}>Add shop</button>
      </div>
      {error && <p role="alert" className="error">{error}</p>}
      <button className="btn small ghost" aria-label={`Hide ${name}`} onClick={() => void attempt(() => hidePlace(ctx, place.id))}>Hide this place</button>
    </div>
  )
}

export function Settings() {
  const session = useSession()
  const ctx = useDataCtx()
  const places = usePlaces({ includeHidden: true })
  const categories = useCategories()
  const [place, setPlace] = useState('')
  const [cat, setCat] = useState('')
  const placeForm = useAttempt()
  const catForm = useAttempt()
  const shown = places.filter((p) => p.hidden_at === null)
  const hidden = places.filter((p) => p.hidden_at !== null)
  return (
    <>
      <Top title="Household settings" backLabel={null} />
      <p className="muted">Signed in as {session.user.name}</p>
      <h3 className="shop-h">Household</h3>
      <div className="seg" role="group" aria-label="Switch household">
        {session.households.map((h) => (
          <button key={h.id} className={session.activeHouseholdId === h.id ? 'on' : ''} onClick={() => { session.setActiveHouseholdId(h.id); go('') }}>{h.name}</button>
        ))}
      </div>
      <button className="btn" onClick={() => void session.signOut()}>Sign out</button>

      <h3 className="shop-h">Places and shops</h3>
      {shown.map((p) => <PlaceCard key={p.id} place={p} />)}
      <div className="inline">
        <input placeholder="New place, e.g. Costco" aria-label="New place name" value={place} onChange={(e) => setPlace(e.target.value)} />
        <button className="btn small" onClick={async () => { if (await placeForm.attempt(() => addPlace(ctx, place))) setPlace('') }}>Add place</button>
      </div>
      {placeForm.error && <p role="alert" className="error">{placeForm.error}</p>}

      {hidden.length > 0 && (
        <>
          <h3 className="shop-h">Hidden places</h3>
          {hidden.map((p) => (
            <div key={p.id} className="card"><span>{p.name as string}</span>{' '}
              <button className="btn small" aria-label={`Show ${p.name as string} again`} onClick={() => void unhidePlace(ctx, p.id)}>Show again</button>
            </div>
          ))}
        </>
      )}

      <h3 className="shop-h">Categories</h3>
      {categories.map((c) => (
        <div key={c.id} className="check-row"><InlineRename label={c.name as string} value={c.name as string} onSave={(text) => renameCategory(ctx, c.id, text)} /></div>
      ))}
      <div className="inline">
        <input placeholder="New category" aria-label="New category name" value={cat} onChange={(e) => setCat(e.target.value)} />
        <button className="btn small" onClick={async () => { if (await catForm.attempt(() => addCategory(ctx, cat))) setCat('') }}>Add category</button>
      </div>
      {catForm.error && <p role="alert" className="error">{catForm.error}</p>}

      <h3 className="shop-h">More</h3>
      <button className="card row-btn" onClick={() => alert('CSV import arrives in Phase 5.')}><span className="grow"><b>Import from CSV</b><span className="muted block">Coming in Phase 5</span></span></button>
      <button className="card row-btn" onClick={() => go('diagnostics')}><span className="grow"><b>Diagnostics</b><span className="muted block">Build, sync and error details</span></span></button>
    </>
  )
}
