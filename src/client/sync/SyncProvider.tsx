import { createContext, useContext, useEffect, useMemo, useRef, type ReactNode } from 'react'
import { now } from '../../shared/clock'
import { useSession } from '../auth/session'
import { installErrorCapture } from '../diagnostics/capture'
import { logEvent, sendPending } from '../diagnostics/events'
import { createSyncEngine, type SyncEngine } from './engine'

type Sync = { engine: SyncEngine; householdId: string }
export const SyncContext = createContext<Sync | null>(null)

export function useSync(): Sync {
  const s = useContext(SyncContext)
  if (!s) throw new Error('useSync must be used inside <SyncProvider>')
  return s
}

/** Starts syncing the active household while the app is open; stops when it unmounts. */
export function SyncProvider({ children }: { children: ReactNode }) {
  const session = useSession()
  const active = useRef(session.activeHouseholdId)
  active.current = session.activeHouseholdId

  const engine = useMemo(() => createSyncEngine({
    fetch: (...args) => globalThis.fetch(...args),
    db: session.db,
    now,
    build: __BUILD_NUMBER__,
    onEvent: (e) => { void logEvent(session.db, e.level, e.event, e.details) },
    onRemoved: () => session.refresh(),
  }), [session.db])

  useEffect(() => {
    engine.start(() => active.current || null)
    const stopCapture = installErrorCapture(session.db)
    let last = engine.status$.get().state
    const off = engine.status$.subscribe(() => {
      const state = engine.status$.get().state
      if (state === 'signed_out') session.signedOut()
      // Reports of problems go out whenever a sync has just worked, so they never need their own timer.
      if (state === 'synced' && last !== 'synced') void sendPending(session.db, (...a) => globalThis.fetch(...a), __BUILD_NUMBER__)
      last = state
    })
    return () => { off(); stopCapture(); engine.stop() }
  }, [engine, session])

  // Switching household syncs the new one straight away.
  useEffect(() => { if (session.activeHouseholdId) void engine.syncNow(session.activeHouseholdId) }, [engine, session.activeHouseholdId])

  return <SyncContext.Provider value={{ engine, householdId: session.activeHouseholdId }}>{children}</SyncContext.Provider>
}
