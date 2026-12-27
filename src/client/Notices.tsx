import { useLiveQuery } from 'dexie-react-hooks'
import type { GroceryDb } from './db/db'

type Notice = { id: string; householdId: string; message: string; at: number }

/** Plain-words explanations for changes the server refused, until the person dismisses them. */
export function Notices({ db, householdId }: { db: GroceryDb; householdId: string }) {
  const notices = useLiveQuery(async () => ((await db.meta.get('notices'))?.value as Notice[] | undefined) ?? [], [db], [] as Notice[])
  const mine = (notices ?? []).filter((n) => n.householdId === householdId)
  if (!mine.length) return null
  const dismiss = async (id: string) => {
    const all = ((await db.meta.get('notices'))?.value as Notice[] | undefined) ?? []
    await db.meta.put({ key: 'notices', value: all.filter((n) => n.id !== id) })
  }
  return (
    <div role="status">
      {mine.map((n) => (
        <p key={n.id} className="demo-banner">{n.message} <button className="btn small" onClick={() => void dismiss(n.id)}>Dismiss</button></p>
      ))}
    </div>
  )
}
