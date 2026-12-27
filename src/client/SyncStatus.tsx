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

export function SyncStatusView({ status, onRefresh, householdName }: { status: Status; onRefresh: () => void; householdName?: string }) {
  const text = statusText(status)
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
