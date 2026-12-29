import { AppProvider } from './store'
import { useHash, go } from './router'
import { Lists } from './Lists'
import { PlaceList } from './PlaceList'
import { Plan } from './Plan'
import { Need } from './Need'
import { Finish } from './Finish'
import { Recent } from './Recent'
import { Inventory } from './Inventory'

function Shell() {
  const p = useHash()
  let screen
  if (p[0] === 'place' && p[2] === 'plan') screen = <Plan placeId={p[1]} />
  else if (p[0] === 'place' && p[2] === 'finish') screen = <Finish placeId={p[1]} />
  else if (p[0] === 'place') screen = <PlaceList placeId={p[1]} />
  else if (p[0] === 'need') screen = <Need placeId={p[1]} />
  else if (p[0] === 'recent') screen = <Recent />
  else if (p[0] === 'inventory') screen = <Inventory />
  else screen = <Lists />
  const tab = ['recent', 'inventory'].includes(p[0]) ? p[0] : p[0] ? '' : 'lists'
  return (
    <div className="app">
      <div className="demo-banner">
        Phase 0 prototype: sample data only, nothing is saved or synced. <a href="#/">Back to the real app</a>
      </div>
      <main>{screen}</main>
      <nav className="tabs" aria-label="Prototype">
        {[['lists', '', 'Lists'], ['inventory', 'inventory', 'Inventory'], ['recent', 'recent', 'Recently bought']].map(([k, path, label]) => (
          <button key={k} className={tab === k ? 'on' : ''} onClick={() => go(path)}>{label}</button>
        ))}
      </nav>
    </div>
  )
}

export default function PrototypeApp() {
  return <AppProvider><Shell /></AppProvider>
}
