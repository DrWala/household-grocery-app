import { useLiveQuery } from 'dexie-react-hooks'
import { useSession } from '../auth/session'
import type { Row } from '../../shared/sync/types'
import { byPosition } from './positions'
import type { DataCtx } from './ops'

/** The database, household and person every screen edits as. */
export function useDataCtx(): DataCtx {
  const s = useSession()
  return { db: s.db, householdId: s.activeHouseholdId, userId: s.user.id }
}

const live = (r: Row) => r.deleted_at === null

export function usePlaces(opts: { includeHidden?: boolean } = {}): Row[] {
  const { db, householdId } = useDataCtx()
  return useLiveQuery(async () => (await db.places.where('household_id').equals(householdId).toArray())
    .filter((p) => live(p) && (opts.includeHidden || p.hidden_at === null)).sort(byPosition), [db, householdId, opts.includeHidden], []) ?? []
}

export function useShops(placeId: string, opts: { includeHidden?: boolean } = {}): Row[] {
  const { db, householdId } = useDataCtx()
  return useLiveQuery(async () => (await db.shops.where('household_id').equals(householdId).toArray())
    .filter((s) => live(s) && s.place_id === placeId && (opts.includeHidden || s.hidden_at === null)).sort(byPosition), [db, householdId, placeId, opts.includeHidden], []) ?? []
}

export function useCategories(): Row[] {
  const { db, householdId } = useDataCtx()
  return useLiveQuery(async () => (await db.categories.where('household_id').equals(householdId).toArray())
    .filter(live).sort((a, b) => String(a.name).localeCompare(String(b.name), 'en')), [db, householdId], []) ?? []
}

export function useItems(opts: { includeHidden?: boolean } = {}): Row[] {
  const { db, householdId } = useDataCtx()
  return useLiveQuery(async () => (await db.items.where('household_id').equals(householdId).toArray())
    .filter((i) => live(i) && (opts.includeHidden || i.hidden_at === null)), [db, householdId, opts.includeHidden], []) ?? []
}

/** Every live link between an item and a place (and shop) in the active household. */
export function useSources(): Row[] {
  const { db, householdId } = useDataCtx()
  return useLiveQuery(async () => (await db.sources.where('household_id').equals(householdId).toArray()).filter(live), [db, householdId], []) ?? []
}

/** Every entry that is still on a list (to buy or in the basket) in the active household. */
export function useOpenEntries(): Row[] {
  const { db, householdId } = useDataCtx()
  return useLiveQuery(async () => (await db.entries.where('household_id').equals(householdId).toArray())
    .filter((e) => live(e) && (e.status === 'to_buy' || e.status === 'in_basket')), [db, householdId], []) ?? []
}

/** Every shop that is not hidden, across all places of the active household. */
export function useAllShops(): Row[] {
  const { db, householdId } = useDataCtx()
  return useLiveQuery(async () => (await db.shops.where('household_id').equals(householdId).toArray())
    .filter((s) => live(s) && s.hidden_at === null).sort(byPosition), [db, householdId], []) ?? []
}
