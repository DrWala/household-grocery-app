export type SyncState = 'synced' | 'syncing' | 'offline' | 'error' | 'update_required' | 'signed_out'

export type SyncStatus = {
  state: SyncState
  /** Changes made on this phone that the server does not have yet. */
  waiting: number
  lastSync: number | null
  lastError: string | null
}

/** A tiny observable store, shaped for React's useSyncExternalStore. */
export type StatusStore = { get(): SyncStatus; subscribe(fn: () => void): () => void }

export function createStatusStore(): StatusStore & { set(patch: Partial<SyncStatus>): void } {
  let status: SyncStatus = { state: 'synced', waiting: 0, lastSync: null, lastError: null }
  const listeners = new Set<() => void>()
  return {
    get: () => status,
    subscribe(fn) { listeners.add(fn); return () => { listeners.delete(fn) } },
    set(patch) {
      status = { ...status, ...patch }
      listeners.forEach((fn) => fn())
    },
  }
}
