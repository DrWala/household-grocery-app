import { useEffect, useSyncExternalStore, type ReactNode } from 'react'
import type { SyncStatus } from '../sync/status'
import type { Updater } from './updater'

const ATTEMPT_KEY = 'updateAttempted'

/** "Update available": shown while a new version is waiting. */
export function UpdateBanner({ updater }: { updater: Updater }) {
  const { updateAvailable } = useSyncExternalStore(updater.store.subscribe, updater.store.get)
  if (!updateAvailable) return null
  return (
    <div className="demo-banner" role="status">
      Update available <button className="btn small" onClick={() => void updater.applyUpdate()}>Update</button>
    </div>
  )
}

/**
 * Replaces the app with an "Update now" screen when the server says this version is too old, but only after
 * this phone's waiting changes were sent, and never while offline. One reload is tried; if that does not help
 * the person is asked to close and reopen the app, so there is never a reload loop.
 */
export function UpdateGate({ updater, status, onRetry, children }: { updater: Updater; status: SyncStatus; onRetry: () => void; children: ReactNode }) {
  const required = status.state === 'update_required' && status.waiting === 0
  const attempted = sessionStorage.getItem(ATTEMPT_KEY) === '1'

  // A freshly loaded page starts out looking "synced"; only a sync that really happened counts.
  useEffect(() => { if (status.state === 'synced' && status.lastSync !== null) sessionStorage.removeItem(ATTEMPT_KEY) }, [status.state, status.lastSync])

  if (!required) return <>{children}<UpdateBanner updater={updater} /></>

  if (attempted) {
    return (
      <div className="join">
        <h1>Close and reopen the app</h1>
        <p>This version is too old to keep syncing. Close the app completely and open it again to get the newest version.</p>
        <button className="btn primary" onClick={onRetry}>Retry</button>
      </div>
    )
  }

  const updateNow = async () => {
    sessionStorage.setItem(ATTEMPT_KEY, '1')
    await updater.checkForUpdate()
    if (updater.store.get().updateAvailable) await updater.applyUpdate()
    else updater.reload()
  }
  return (
    <div className="join">
      <h1>Update needed</h1>
      <p>A newer version of the app is needed to keep syncing. Your changes have been saved and sent.</p>
      <button className="btn primary big" onClick={() => void updateNow()}>Update now</button>
    </div>
  )
}
