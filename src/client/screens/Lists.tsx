import { useMemo } from 'react'
import { go } from '../router'
import { usePolling } from '../sync/usePolling'
import { useItems, useOpenEntries, usePlaces, useShops, useSources } from '../data/hooks'

function PlaceCard({ place, count, toBuy, inBasket }: { place: { id: string; name: string }; count: number; toBuy: number; inBasket: number }) {
  const shops = useShops(place.id)
  return (
    <button className="card row-btn" onClick={() => go(`place/${place.id}`)} style={{ flexDirection: 'column', alignItems: 'flex-start' }}>
      <b>{place.name}</b>
      <span className="count block">{toBuy || inBasket ? [toBuy ? `${toBuy} to buy` : '', inBasket ? `${inBasket} in basket` : ''].filter(Boolean).join(' · ') : 'Nothing on this list'}</span>
      <span className="muted block">{shops.length ? shops.map((s) => s.name as string).join(', ') : 'No separate shops'}</span>
      <span className="muted block">{count} {count === 1 ? 'item' : 'items'} can be bought here</span>
    </button>
  )
}

/** The shopping lists: one card per place with what is left to buy, plus the quick ways to add something. */
export function Lists() {
  usePolling()
  const places = usePlaces()
  const items = useItems()
  const sources = useSources()
  const open = useOpenEntries()
  const counts = useMemo(() => {
    const visible = new Set(items.map((i) => i.id))
    const byPlace = new Map<string, Set<string>>()
    for (const s of sources) {
      if (!visible.has(s.item_id as string)) continue
      const set = byPlace.get(s.place_id as string) ?? new Set<string>()
      set.add(s.item_id as string)
      byPlace.set(s.place_id as string, set)
    }
    return byPlace
  }, [items, sources])
  const entries = (placeId: string, status: string) => open.filter((e) => e.place_id === placeId && e.status === status).length

  return (
    <>
      <div className="top"><div className="top-title"><h1>Shopping lists</h1></div></div>
      <div className="actions">
        <button className="btn primary" onClick={() => go('need')}>I need something</button>
        <button className="btn" onClick={() => go('recent')}>Recently bought</button>
      </div>
      <div className="stack">
        {places.map((p) => <PlaceCard key={p.id} place={{ id: p.id, name: p.name as string }} count={counts.get(p.id)?.size ?? 0} toBuy={entries(p.id, 'to_buy')} inBasket={entries(p.id, 'in_basket')} />)}
      </div>
      {places.length === 0 && <p className="empty">No places yet. Add a place in Settings.</p>}
      <p className="muted"><a href="#/proto">Phase 0 prototype (sample data, nothing is saved)</a></p>
    </>
  )
}
