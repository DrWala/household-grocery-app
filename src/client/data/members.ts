import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect } from 'react'
import type { GroceryDb } from '../db/db'
import { useDataCtx } from './hooks'

type Member = { id: string; name: string }
const key = (householdId: string) => `members:${householdId}`

/** Fetches who is in the household and keeps the answer on the phone. Never throws: offline simply keeps the old list. */
export async function refreshMembers(db: GroceryDb, householdId: string, fetchFn: typeof fetch = fetch): Promise<void> {
  try {
    const headers: Record<string, string> = typeof __BUILD_NUMBER__ !== 'undefined' ? { 'x-build': String(__BUILD_NUMBER__) } : {}
    const res = await fetchFn(`/api/households/${householdId}/members`, { headers, credentials: 'same-origin' })
    if (!res.ok) return
    const list = (await res.json()) as Member[]
    if (!Array.isArray(list)) return
    await db.meta.put({ key: key(householdId), value: list.filter((m) => typeof m?.id === 'string' && typeof m?.name === 'string').map((m) => ({ id: m.id, name: m.name })) })
  } catch { /* offline or server trouble: keep what we have */ }
}

export async function loadMembers(db: GroceryDb, householdId: string): Promise<Map<string, string>> {
  const list = ((await db.meta.get(key(householdId)))?.value as Member[] | undefined) ?? []
  return new Map(list.map((m) => [m.id, m.name]))
}

export const memberName = (names: Map<string, string>, userId: string): string => names.get(userId) ?? 'Someone'

const NONE = new Map<string, string>()

/** Names of everyone in the household, from the phone's own copy, refreshed when the app opens or comes back. */
export function useMembers(): Map<string, string> {
  const { db, householdId } = useDataCtx()
  useEffect(() => {
    const refresh = () => { if (navigator.onLine !== false) void refreshMembers(db, householdId) }
    refresh()
    const onVisible = () => { if (document.visibilityState === 'visible') refresh() }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [db, householdId])
  return useLiveQuery(() => loadMembers(db, householdId), [db, householdId], NONE) ?? NONE
}
