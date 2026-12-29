import { useMemo } from 'react'
import { go } from '../router'
import { useItems, usePlaces, useShops, useSources } from '../data/hooks'

function PlaceCard({ place, count }: { place: { id: string; name: string }; count: number }) {
  const shops = useShops(place.id)
  return (
    <button className="card row-btn" onClick={() => go(`place/${place.id}`)} style={{ flexDirection: 'column', alignItems: 'flex-start' }}>
      <b>{place.name}</b>
      <span className="muted block">{shops.length ? shops.map((s) => s.name as string).join(', ') : 'No separate shops'}</span>
      <span className="muted block">{count} {count === 1 ? 'item' : 'items'} can be bought here</span>
    </button>
  )
}

/** Phase 2: the real places and what can be bought at each. Shopping lists themselves arrive in Phase 3. */
export function Lists() {
  const places = usePlaces()
  const items = useItems()
  const sources = useSources()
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

  return (
    <>
      <div className="top"><div className="top-title"><h1>Shopping lists</h1></div></div>
      <p className="muted">Shopping lists arrive in the next phase. For now you can set up your places and the items you buy.</p>
      <div className="stack">
        {places.map((p) => <PlaceCard key={p.id} place={{ id: p.id, name: p.name as string }} count={counts.get(p.id)?.size ?? 0} />)}
      </div>
      {places.length === 0 && <p className="empty">No places yet. Add a place in Settings.</p>}
      <p className="muted"><a href="#/proto">Phase 0 prototype (sample data, nothing is saved)</a></p>
    </>
  )
}
