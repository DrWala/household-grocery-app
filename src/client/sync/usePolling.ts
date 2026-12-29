import { useContext, useEffect } from 'react'
import { createPoller } from './polling'
import { SyncContext } from './SyncProvider'

/** Call from a list screen: checks gently for other people's changes while that screen is open. */
export function usePolling(): void {
  const sync = useContext(SyncContext)
  const engine = sync?.engine
  const householdId = sync?.householdId
  useEffect(() => {
    if (!engine || !householdId) return
    const poller = createPoller({ sync: () => engine.syncNow(householdId) })
    poller.start()
    return () => poller.stop()
  }, [engine, householdId])
}
