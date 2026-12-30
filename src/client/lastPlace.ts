/** The list used last on this phone, per household. Only a convenience, so it lives in the phone's own storage and is never synced. */
const key = (householdId: string) => `lastPlace:${householdId}`

export const rememberPlace = (householdId: string, placeId: string): void => {
  try { localStorage.setItem(key(householdId), placeId) } catch { /* storage unavailable: just forget */ }
}

/** The remembered list if it still exists, else Singapore if there is one, else the only place, else nothing. */
export function defaultPlace(householdId: string, places: Array<{ id: string; name?: unknown }>): string | undefined {
  let last: string | null = null
  try { last = localStorage.getItem(key(householdId)) } catch { /* ignore */ }
  if (last && places.some((p) => p.id === last)) return last
  const singapore = places.find((p) => String(p.name).trim().toLowerCase() === 'singapore')
  return singapore?.id ?? (places.length === 1 ? places[0].id : undefined)
}
