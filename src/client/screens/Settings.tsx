import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useSession } from '../auth/session'
import { CommitInput } from '../components/CommitInput'
import { InlineRename } from '../components/InlineRename'
import { addCategory, addPlace, addShop, categoryUseCount, deleteCategory, editShop, hidePlace, hideShop, renameCategory, renamePlace, setShowAtHome, unhidePlace, unhideShop, ValidationError } from '../data/places'
import { useCategories, useDataCtx, usePlaces, useShops } from '../data/hooks'
import type { Row } from '../../shared/sync/types'
import { go, replace } from '../router'
import { Top } from '../ui'

/** A small "Are you sure?" strip shown in place of the action until the person answers. */
function Confirm({ question, yes, no = 'No, keep it', onYes, onNo }: { question: ReactNode; yes: string; no?: string; onYes: () => void; onNo: () => void }) {
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => { box.current?.scrollIntoView?.({ block: 'nearest' }) }, []) // never open hidden behind the tab bar
  return (
    <div className="confirm" role="group" aria-label="Confirm" ref={box}>
      <span>{question}</span>
      <div className="confirm-actions">
        <button className="btn small primary" onClick={onYes}>{yes}</button>
        <button className="btn small" onClick={onNo}>{no}</button>
      </div>
    </div>
  )
}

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

/** A heading you tap to open or close what is under it, so a long page stays short. */
function Collapsible({ title, count, children }: { title: string; count?: string; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="card collapsible">
      <button className="collapse-head" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="grow"><b>{title}</b>{count && <span className="muted block">{count}</span>}</span>
        <span aria-hidden>{open ? '▲' : '▼'}</span>
      </button>
      {open && <div className="collapse-body">{children}</div>}
    </div>
  )
}

function ShopBlock({ shop }: { shop: Row }) {
  const ctx = useDataCtx()
  const { error, attempt } = useAttempt()
  const [confirm, setConfirm] = useState(false)
  const [refused, setRefused] = useState(false) // the last hide was refused: offer a way to the list
  const [noteOpen, setNoteOpen] = useState(false)
  const name = shop.name as string
  const note = (shop.note as string) ?? ''
  return (
    <div className="shop-block">
      <div className="row">
        <InlineRename label={`shop ${name}`} value={name} onSave={(text) => editShop(ctx, shop.id, { name: text })} />
        {!note && !noteOpen && <button className="btn small ghost" onClick={() => setNoteOpen(true)}>Add note</button>}
        <button className="btn small ghost" aria-label={`Hide shop ${name}`} onClick={() => setConfirm(true)}>Hide</button>
      </div>
      {confirm && <Confirm question={<>Hide {name}?</>} yes="Yes, hide it" onNo={() => setConfirm(false)} onYes={() => { setConfirm(false); void attempt(() => hideShop(ctx, shop.id)).then((ok) => setRefused(!ok)) }} />}
      {error && <p role="alert" className="error">{error}</p>}
      {error && refused && <button className="btn small" onClick={() => go(`place/${shop.place_id as string}?shop=${shop.id}`)}>Open that list</button>}
      {(note || noteOpen) && (
        <label className="note-field"><span className="muted">Note</span>
          <CommitInput value={note} placeholder="Note, e.g. use the blue card" aria-label={`Note for shop ${name}`} autoFocus={noteOpen && !note}
            onCommit={(text) => void attempt(() => editShop(ctx, shop.id, { note: text }))} />
        </label>
      )}
    </div>
  )
}

function PlaceCard({ place }: { place: Row }) {
  const ctx = useDataCtx()
  const shops = useShops(place.id as string, { includeHidden: true })
  const [shop, setShop] = useState('')
  const { error, attempt } = useAttempt()
  const [confirmHide, setConfirmHide] = useState(false)
  const [refused, setRefused] = useState(false) // the last hide was refused: offer a way to the list
  const name = place.name as string
  const addShopNow = async () => { if (await attempt(() => addShop(ctx, place.id, shop, ''))) setShop('') }
  const visible = shops.filter((sh) => sh.hidden_at === null)
  return (
    <Collapsible title={name} count={visible.length ? `${visible.length} ${visible.length === 1 ? 'shop' : 'shops'}` : 'No shops'}>
      <InlineRename label={name} value={name} buttonText="Rename place" hideName onSave={(text) => renamePlace(ctx, place.id, text)} />
      <label className="check-row">
        <input type="checkbox" checked={Boolean(place.show_at_home)} onChange={(e) => void setShowAtHome(ctx, place.id, e.target.checked)} />
        <span>Show how many are at home when adding items</span>
      </label>
      {visible.map((sh) => <ShopBlock key={sh.id} shop={sh} />)}
      {shops.filter((sh) => sh.hidden_at !== null).map((sh) => (
        <div key={sh.id} className="muted">Hidden shop: {sh.name as string}{' '}
          <button className="btn small ghost" aria-label={`Show shop ${sh.name as string} again`} onClick={() => void unhideShop(ctx, sh.id)}>Show again</button>
        </div>
      ))}
      <div className="inline">
        <input placeholder="New shop name" aria-label={`New shop in ${name}`} value={shop} onChange={(e) => setShop(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void addShopNow() }} />
        <button className="btn small" onClick={() => void addShopNow()}>Add shop</button>
      </div>
      {error && <p role="alert" className="error">{error}</p>}
      {error && refused && <button className="btn small" onClick={() => go(`place/${place.id}`)}>Open that list</button>}
      {confirmHide
        ? <Confirm question={<>Hide {name}?</>} yes="Yes, hide it" onNo={() => setConfirmHide(false)} onYes={() => { setConfirmHide(false); void attempt(() => hidePlace(ctx, place.id)).then((ok) => setRefused(!ok)) }} />
        : <button className="btn small ghost" aria-label={`Hide ${name}`} onClick={() => setConfirmHide(true)}>Hide this place</button>}
    </Collapsible>
  )
}

function CategoryRow({ category }: { category: Row }) {
  const ctx = useDataCtx()
  const name = category.name as string
  const [asking, setAsking] = useState<number | null>(null)
  return (
    <div className="shop-block">
      <div className="row">
        <InlineRename label={name} value={name} onSave={(text) => renameCategory(ctx, category.id, text)} />
        <button className="btn small ghost" aria-label={`Delete category ${name}`} onClick={async () => setAsking(await categoryUseCount(ctx, category.id))}>Delete</button>
      </div>
      {asking !== null && (
        <Confirm question={asking ? <>Delete {name}? {asking} {asking === 1 ? 'item uses' : 'items use'} it and will show under Other.</> : <>Delete {name}?</>}
          yes="Yes, delete it" onNo={() => setAsking(null)} onYes={() => { setAsking(null); void deleteCategory(ctx, category.id) }} />
      )}
    </div>
  )
}

export function Settings() {
  const session = useSession()
  const ctx = useDataCtx()
  const places = usePlaces({ includeHidden: true })
  const categories = useCategories()
  const [place, setPlace] = useState('')
  const [signingOut, setSigningOut] = useState(false)
  const [cat, setCat] = useState('')
  const placeForm = useAttempt()
  const catForm = useAttempt()
  const addPlaceNow = async () => { if (await placeForm.attempt(() => addPlace(ctx, place))) setPlace('') }
  const addCategoryNow = async () => { if (await catForm.attempt(() => addCategory(ctx, cat))) setCat('') }
  const shown = places.filter((p) => p.hidden_at === null)
  const hidden = places.filter((p) => p.hidden_at !== null)
  return (
    <>
      <Top title="Household settings" backLabel="Lists" onBack={() => replace('')} />
      <p className="muted">Signed in as {session.user.name}</p>
      {session.households.length > 1 && (
        <>
          <h3 className="shop-h">Household</h3>
          <div className="seg" role="group" aria-label="Switch household">
            {session.households.map((h) => (
              <button key={h.id} className={session.activeHouseholdId === h.id ? 'on' : ''} onClick={() => { session.setActiveHouseholdId(h.id); go('') }}>{h.name}</button>
            ))}
          </div>
        </>
      )}

      <h3 className="shop-h">Places and shops</h3>
      {shown.map((p) => <PlaceCard key={p.id} place={p} />)}
      <div className="inline">
        <input placeholder="New place, e.g. Costco" aria-label="New place name" value={place} onChange={(e) => setPlace(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void addPlaceNow() }} />
        <button className="btn small" onClick={() => void addPlaceNow()}>Add place</button>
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

      <Collapsible title="Categories" count={`${categories.length} ${categories.length === 1 ? 'category' : 'categories'}`}>
        {categories.map((c) => <CategoryRow key={c.id} category={c} />)}
        <div className="inline">
          <input placeholder="New category" aria-label="New category name" value={cat} onChange={(e) => setCat(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void addCategoryNow() }} />
          <button className="btn small" onClick={() => void addCategoryNow()}>Add category</button>
        </div>
        {catForm.error && <p role="alert" className="error">{catForm.error}</p>}
      </Collapsible>

      <h3 className="shop-h">More</h3>
      <button className="card row-btn" onClick={() => alert('CSV import arrives in Phase 5.')}><span className="grow"><b>Import from CSV</b><span className="muted block">Coming in Phase 5</span></span></button>
      <button className="card row-btn" onClick={() => go('diagnostics')}><span className="grow"><b>Diagnostics</b><span className="muted block">Build, sync and error details</span></span></button>

      <h3 className="shop-h">This phone</h3>
      {signingOut
        ? <Confirm question="Sign out? Anything not yet synced from this phone is lost, and you will need a new code to come back." yes="Yes, sign out" onYes={() => void session.signOut()} onNo={() => setSigningOut(false)} no="No, stay signed in" />
        : <button className="btn" onClick={() => setSigningOut(true)}>Sign out</button>}
    </>
  )
}
