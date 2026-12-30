import { useLiveQuery } from 'dexie-react-hooks'
import { now } from '../../shared/clock'
import type { Row } from '../../shared/sync/types'
import type { GroceryDb } from '../db/db'
import { useDataCtx } from './hooks'
import { loadMembers, memberName } from './members'

export const RECENT_DAYS = 60
export type RecentEntry = { entry: Row; itemName: string; placeName: string; at: number; by: string; auto: boolean }

/** Entries cleared in the last 60 days (by finishing a shop or by the 7-day automatic clear), newest first. */
export async function loadRecent(db: GroceryDb, householdId: string, names: Map<string, string>, current: number = now()): Promise<RecentEntry[]> {
  const live = (r: Row) => r.deleted_at === null
  const [entries, items, places] = await Promise.all((['entries', 'items', 'places'] as const).map(async (t) => (await db[t].where('household_id').equals(householdId).toArray()).filter(live)))
  const itemName = new Map(items.map((i) => [i.id, String(i.name ?? '')]))
  const placeName = new Map(places.map((p) => [p.id, String(p.name ?? '')]))
  return entries
    .filter((e) => e.status === 'cleared' && typeof e.cleared_at === 'number' && e.cleared_at > current - RECENT_DAYS * 86_400_000)
    .sort((a, b) => Number(b.cleared_at) - Number(a.cleared_at))
    .map((e) => ({
      entry: e, itemName: itemName.get(e.item_id as string) ?? 'Item', placeName: placeName.get(e.place_id as string) ?? '', at: Number(e.cleared_at),
      by: e.cleared_by ? memberName(names, e.cleared_by as string) : '', auto: e.clear_reason === 'auto',
    }))
}

export function useRecent(): RecentEntry[] | undefined {
  const { db, householdId } = useDataCtx()
  return useLiveQuery(async () => loadRecent(db, householdId, await loadMembers(db, householdId)), [db, householdId])
}
