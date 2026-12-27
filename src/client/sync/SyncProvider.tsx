import { createContext, useContext, useEffect, useMemo, useRef, type ReactNode } from 'react'
import { now } from '../../shared/clock'
import { useSession } from '../auth/session'
import { createSyncEngine, type SyncEngine } from './engine'

type Sync = { engine: SyncEngine; householdId: string }
const SyncContext = createContext<Sync | null>(null)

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
    onEvent: (e) => { void session.db.events.add(e) },
  }), [session.db])

  useEffect(() => {
    engine.start(() => active.current || null)
    const off = engine.status$.subscribe(() => { if (engine.status$.get().state === 'signed_out') session.signedOut() })
    return () => { off(); engine.stop() }
  }, [engine, session])

  // Switching household syncs the new one straight away.
  useEffect(() => { if (session.activeHouseholdId) void engine.syncNow(session.activeHouseholdId) }, [engine, session.activeHouseholdId])

  return <SyncContext.Provider value={{ engine, householdId: session.activeHouseholdId }}>{children}</SyncContext.Provider>
}
