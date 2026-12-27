import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { fetchMe, logout, type Me } from '../api'
import { CodeEntry } from './CodeEntry'
import { SessionContext } from './session'

type State = { kind: 'loading' } | { kind: 'out' } | { kind: 'error' } | { kind: 'in'; me: Me }

/** Shows the app only to a logged-in person; otherwise asks for a code. */
export function Gate({ children }: { children: ReactNode }) {
  const [state, setState] = useState<State>({ kind: 'loading' })
  const load = useCallback(() => {
    setState({ kind: 'loading' })
    fetchMe().then((me) => setState(me ? { kind: 'in', me } : { kind: 'out' }), () => setState({ kind: 'error' }))
  }, [])
  useEffect(load, [load])

  if (state.kind === 'loading') return <p className="empty">Loading…</p>
  if (state.kind === 'error')
    return <div className="join"><p>Can't reach the server.</p><button className="btn primary" onClick={load}>Try again</button></div>
  if (state.kind === 'out') return <CodeEntry onJoined={(me) => setState({ kind: 'in', me })} />
  const signOut = async () => { await logout(); setState({ kind: 'out' }) }
  return <SessionContext.Provider value={{ ...state.me, signOut }}>{children}</SessionContext.Provider>
}
