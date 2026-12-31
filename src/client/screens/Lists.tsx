import { useSession } from '../auth/session'
import { householdLabel } from '../SyncStatus'
import { Menu } from '../components/Menu'
import { go } from '../router'
import { usePolling } from '../sync/usePolling'
import { useOpenEntries, usePlaces, useShops } from '../data/hooks'

function PlaceCard({ place, toBuy, inBasket, waitingByShop }: { place: { id: string; name: string }; toBuy: number; inBasket: number; waitingByShop: Map<string, number> }) {
  const shops = useShops(place.id).filter((s) => (waitingByShop.get(s.id as string) ?? 0) > 0)
  return (
    <div className="card place-card">
      <button className="row-btn" onClick={() => go(`place/${place.id}`)} style={{ flexDirection: 'column', alignItems: 'flex-start' }}>
        <b>{place.name}</b>
        <span className="count block">{toBuy || inBasket ? [toBuy ? `${toBuy} to buy` : '', inBasket ? `${inBasket} in basket` : ''].filter(Boolean).join(' · ') : 'Nothing on this list'}</span>
      </button>
      {shops.length > 0 && (
        <div className="shop-chips" role="group" aria-label={`Shops at ${place.name}`}>
          {shops.map((s) => <button key={s.id as string} className="chip" onClick={() => go(`place/${place.id}?shop=${s.id}`)}>{`${s.name as string} · ${waitingByShop.get(s.id as string)}`}</button>)}
        </div>
      )}
    </div>
  )
}

/** The shopping lists: one card per place with what is left to buy, plus the quick ways to add something. */
export function Lists() {
  usePolling()
  const session = useSession()
  const household = householdLabel(session.households, session.activeHouseholdId) // only when there is more than one to tell apart
  const places = usePlaces()
  const open = useOpenEntries()
  const entries = (placeId: string, status: string) => open.filter((e) => e.place_id === placeId && e.status === status).length

  const waitingByShop = (placeId: string) => {
    const m = new Map<string, number>()
    for (const e of open) if (e.place_id === placeId && e.status === 'to_buy' && e.shop_id) m.set(e.shop_id as string, (m.get(e.shop_id as string) ?? 0) + 1)
    return m
  }

  return (
    <>
      <div className="top"><div className="top-title"><h1>Shopping lists</h1>{household && <div className="muted">{household}</div>}</div><Menu /></div>
      <div className="actions">
        <button className="btn primary" onClick={() => go('need')}>Plan shopping list</button>
        <button className="btn" onClick={() => go('recent')}>Recently bought</button>
      </div>
      <div className="stack">
        {places.map((p) => <PlaceCard key={p.id} place={{ id: p.id, name: p.name as string }} toBuy={entries(p.id, 'to_buy')} inBasket={entries(p.id, 'in_basket')} waitingByShop={waitingByShop(p.id)} />)}
      </div>
      {places.length === 0 && <p className="empty">No places yet. Add a place in Settings.</p>}
    </>
  )
}
