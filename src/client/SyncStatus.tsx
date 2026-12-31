import { useSyncExternalStore } from 'react'
import type { SyncStatus as Status } from './sync/status'
import { useSync } from './sync/SyncProvider'

export function statusText(s: Status): string {
  switch (s.state) {
    case 'synced': return 'Synced'
    case 'syncing': return 'Syncing…'
    case 'offline': return s.waiting > 0 ? `Offline, ${s.waiting} ${s.waiting === 1 ? 'change' : 'changes'} waiting` : 'Offline'
    case 'error': return 'Problem: tap for details'
    case 'update_required': return 'Update needed'
    case 'signed_out': return 'Signed out'
  }
}

const DOT: Record<Status['state'], string> = { synced: 'ok', syncing: 'busy', offline: 'warn', error: 'bad', update_required: 'bad', signed_out: 'bad' }

/** The household's name, only when there is more than one to tell apart. */
export const householdLabel = (households: Array<{ id: string; name: string }>, activeId: string): string | undefined =>
  households.length > 1 ? households.find((h) => h.id === activeId)?.name : undefined

export function SyncStatusView({ status, onRefresh, householdName }: { status: Status; onRefresh: () => void; householdName?: string }) {
  const text = statusText(status)
  if (status.state === 'synced' || status.state === 'syncing') {
    // All is well: no row, just a dot in the corner. Tapping it refreshes.
    return (
      <button className="sync-dot" aria-label={`${text}${status.waiting > 0 ? `, ${status.waiting} ${status.waiting === 1 ? 'change' : 'changes'} waiting` : ''}. Tap to refresh`} onClick={onRefresh}>
        <span className={`dot ${DOT[status.state]}`} />{status.waiting > 0 && <span className="sync-count">{status.waiting}</span>}<span className="sr-only">{text}</span>
      </button>
    )
  }
  return (
    <div className="status">
      <span className={`dot ${DOT[status.state]}`} />{' '}
      {status.state === 'error' ? <a href="#/diagnostics">{text}</a> : <span>{text}</span>}
      {householdName && <> · {householdName}</>}
      <button className="btn ghost small refresh" onClick={onRefresh}>Refresh</button>
    </div>
  )
}

export function SyncStatus({ householdName }: { householdName?: string }) {
  const { engine, householdId } = useSync()
  const status = useSyncExternalStore(engine.status$.subscribe, engine.status$.get)
  return <SyncStatusView status={status} householdName={householdName} onRefresh={() => { void engine.syncNow(householdId) }} />
}
