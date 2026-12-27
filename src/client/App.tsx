import { AppProvider } from './store'
import { useHash, go } from './router'
import { Lists } from './screens/Lists'
import { PlaceList } from './screens/PlaceList'
import { Plan } from './screens/Plan'
import { Need } from './screens/Need'
import { Finish } from './screens/Finish'
import { Recent } from './screens/Recent'
import { Inventory } from './screens/Inventory'
import { Settings } from './screens/Settings'
import { Diagnostics } from './screens/Diagnostics'
import { Gate } from './auth/Gate'
import { useSession } from './auth/session'
import { Join } from './auth/Join'
import { PullToRefresh } from './PullToRefresh'
import { SyncStatus } from './SyncStatus'
import { SyncProvider, useSync } from './sync/SyncProvider'
import { UpdateGate } from './update/UpdateScreens'
import { updater } from './update/instance'
import { useSyncExternalStore, type ReactNode } from 'react'

function Shell() {
  const p = useHash()
  const { engine, householdId } = useSync()
  const session = useSession()
  let screen
  if (p[0] === 'place' && p[2] === 'plan') screen = <Plan placeId={p[1]} />
  else if (p[0] === 'place' && p[2] === 'finish') screen = <Finish placeId={p[1]} />
  else if (p[0] === 'place') screen = <PlaceList placeId={p[1]} />
  else if (p[0] === 'need') screen = <Need placeId={p[1]} />
  else if (p[0] === 'recent') screen = <Recent />
  else if (p[0] === 'inventory') screen = <Inventory />
  else if (p[0] === 'settings') screen = <Settings />
  else if (p[0] === 'diagnostics') screen = <Diagnostics updater={updater} />
  else screen = <Lists />
  const tab = ['recent', 'inventory', 'settings'].includes(p[0]) ? p[0] : p[0] ? '' : 'lists'
  return (
    <div className="app">
      <div className="demo-banner">Prototype screens: sample data only, nothing is saved. Your login is real.</div>
      <SyncStatus householdName={session.households.find((h) => h.id === householdId)?.name} />
      <PullToRefresh onRefresh={() => engine.syncNow(householdId)}><main>{screen}</main></PullToRefresh>
      <nav className="tabs" aria-label="Main">
        {[['lists', '', 'Lists'], ['inventory', 'inventory', 'Inventory'], ['recent', 'recent', 'Recently bought'], ['settings', 'settings', 'Settings']].map(([k, path, label]) => (
          <button key={k} className={tab === k || (k === 'lists' && tab === 'lists') ? 'on' : ''} onClick={() => go(path)}>{label}</button>
        ))}
      </nav>
    </div>
  )
}

function WithUpdates({ children }: { children: ReactNode }) {
  const { engine, householdId } = useSync()
  const status = useSyncExternalStore(engine.status$.subscribe, engine.status$.get)
  return <UpdateGate updater={updater} status={status} onRetry={() => { void engine.syncNow(householdId) }}>{children}</UpdateGate>
}

export default function App() {
  // The invite QR opens /join#CODE; that page never talks to the server.
  if (location.pathname === '/join') return <Join code={decodeURIComponent(location.hash.slice(1))} />
  return <Gate><SyncProvider><WithUpdates><AppProvider><Shell /></AppProvider></WithUpdates></SyncProvider></Gate>
}
