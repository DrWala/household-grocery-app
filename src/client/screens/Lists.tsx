import { go } from '../router'
import { usePolling } from '../sync/usePolling'
import { useOpenEntries, usePlaces } from '../data/hooks'

function PlaceCard({ place, toBuy, inBasket }: { place: { id: string; name: string }; toBuy: number; inBasket: number }) {
  return (
    <button className="card row-btn" onClick={() => go(`place/${place.id}`)} style={{ flexDirection: 'column', alignItems: 'flex-start' }}>
      <b>{place.name}</b>
      <span className="count block">{toBuy || inBasket ? [toBuy ? `${toBuy} to buy` : '', inBasket ? `${inBasket} in basket` : ''].filter(Boolean).join(' · ') : 'Nothing on this list'}</span>
    </button>
  )
}

/** The shopping lists: one card per place with what is left to buy, plus the quick ways to add something. */
export function Lists() {
  usePolling()
  const places = usePlaces()
  const open = useOpenEntries()
  const entries = (placeId: string, status: string) => open.filter((e) => e.place_id === placeId && e.status === status).length

  return (
    <>
      <div className="top"><div className="top-title"><h1>Shopping lists</h1></div></div>
      <div className="actions">
        <button className="btn primary" onClick={() => go('need')}>I need something</button>
        <button className="btn" onClick={() => go('recent')}>Recently bought</button>
      </div>
      <div className="stack">
        {places.map((p) => <PlaceCard key={p.id} place={{ id: p.id, name: p.name as string }} toBuy={entries(p.id, 'to_buy')} inBasket={entries(p.id, 'in_basket')} />)}
      </div>
      {places.length === 0 && <p className="empty">No places yet. Add a place in Settings.</p>}
    </>
  )
}
