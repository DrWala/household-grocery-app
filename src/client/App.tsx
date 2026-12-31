import { useSyncExternalStore, type ReactNode } from 'react'
import { useHash, go, hashQuery } from './router'
import { showsTabs } from './tabs'
import { Lists } from './screens/Lists'
import { Inventory } from './screens/Inventory'
import { Settings } from './screens/Settings'
import { PlaceList } from './screens/PlaceList'
import { Need } from './screens/Need'
import { Finish } from './screens/Finish'
import { Recent } from './screens/Recent'
import { Diagnostics } from './screens/Diagnostics'
import PrototypeApp from './screens/prototype/PrototypeApp'
import { Gate } from './auth/Gate'
import { useSession } from './auth/session'
import { Join } from './auth/Join'
import { PullToRefresh } from './PullToRefresh'
import { Notices } from './Notices'
import { SyncStatus, householdLabel } from './SyncStatus'
import { SyncProvider, useSync } from './sync/SyncProvider'
import { UpdateGate } from './update/UpdateScreens'
import { updater } from './update/instance'

function Shell() {
  const p = useHash()
  const { engine, householdId } = useSync()
  const session = useSession()
  let screen
  if (p[0] === 'inventory') screen = <Inventory />
  else if (p[0] === 'settings') screen = <Settings />
  else if (p[0] === 'place' && p[1] && p[2] === 'finish') screen = <Finish placeId={p[1]} />
  else if (p[0] === 'recent') screen = <Recent />
  else if (p[0] === 'place' && p[1]) screen = <PlaceList placeId={p[1]} />
  else if (p[0] === 'need') screen = <Need placeId={p[1]} />
  else if (p[0] === 'diagnostics') screen = <Diagnostics updater={updater} />
  else screen = <Lists />
  // Anything under a list (place, need, finish, recent) belongs to the Lists tab, including the form opened from "Plan shopping list" or "Add to list".
  const fromList = p[0] === 'inventory' && hashQuery().has('new')
  const tab = fromList ? 'lists' : ['inventory', 'settings'].includes(p[0]) ? p[0] : 'lists'
  return (
    <div className={'app' + (showsTabs(p, fromList) ? '' : ' no-tabs')}>
      <SyncStatus householdName={householdLabel(session.households, householdId)} />
      <Notices db={session.db} householdId={householdId} />
      <PullToRefresh onRefresh={() => engine.syncNow(householdId)}><main>{screen}</main></PullToRefresh>
      {showsTabs(p, fromList) && <nav className="tabs" aria-label="Main">
        {[['lists', '', 'Lists'], ['inventory', 'inventory', 'Inventory'], ['settings', 'settings', 'Settings']].map(([k, path, label]) => (
          <button key={k} className={tab === k ? 'on' : ''} onClick={() => go(path)}>{label}</button>
        ))}
      </nav>}
    </div>
  )
}

function WithUpdates({ children }: { children: ReactNode }) {
  const { engine, householdId } = useSync()
  const status = useSyncExternalStore(engine.status$.subscribe, engine.status$.get)
  return <UpdateGate updater={updater} status={status} onRetry={() => { void engine.syncNow(householdId) }}>{children}</UpdateGate>
}

const subscribeHash = (fn: () => void) => { window.addEventListener('hashchange', fn); return () => window.removeEventListener('hashchange', fn) }

export default function App() {
  const hash = useSyncExternalStore(subscribeHash, () => location.hash)
  // The invite QR opens /join#CODE; that page never talks to the server.
  if (location.pathname === '/join') return <Join code={decodeURIComponent(location.hash.slice(1))} />
  // The Phase 0 prototype keeps its sample data and needs no login.
  if (hash.startsWith('#/proto')) return <PrototypeApp />
  return <Gate><SyncProvider><WithUpdates><Shell /></WithUpdates></SyncProvider></Gate>
}
