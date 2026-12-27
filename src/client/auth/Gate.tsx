import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { fetchMe, logout, type Me } from '../api'
import { db as defaultDb } from '../db/instance'
import type { GroceryDb } from '../db/db'
import { wipeAll, wipeHousehold } from '../db/mutate'
import { CodeEntry } from './CodeEntry'
import { SessionContext } from './session'

type State = { kind: 'loading' } | { kind: 'out' } | { kind: 'error' } | { kind: 'in'; me: Me }

const ACTIVE_KEY = 'activeHousehold'

/**
 * Shows the app only to a logged-in person; otherwise asks for a code. Once someone has logged in, the app
 * keeps working without a connection: the login is remembered on the phone. The server ending the login
 * (or removing the person from a household) deletes that local data the next time the phone connects.
 */
export function Gate({ children, db = defaultDb }: { children: ReactNode; db?: GroceryDb }) {
  const [state, setState] = useState<State>({ kind: 'loading' })
  const [active, setActive] = useState<string | null>(() => localStorage.getItem(ACTIVE_KEY))

  const load = useCallback(() => {
    setState({ kind: 'loading' })
    void (async () => {
      const cached = ((await db.meta.get('login').catch(() => undefined))?.value as Me | undefined) ?? null
      let me: Me | null
      try {
        me = await fetchMe()
      } catch {
        setState(cached ? { kind: 'in', me: cached } : { kind: 'error' })
        return
      }
      if (!me) {
        await wipeAll(db)
        setState({ kind: 'out' })
        return
      }
      for (const old of cached?.households ?? []) {
        if (!me.households.some((h) => h.id === old.id)) await wipeHousehold(db, old.id)
      }
      await db.meta.put({ key: 'login', value: me })
      setState({ kind: 'in', me })
    })()
  }, [db])
  useEffect(load, [load])

  if (state.kind === 'loading') return <p className="empty">Loading…</p>
  if (state.kind === 'error')
    return (
      <div className="join">
        <p>Can't reach the server.</p>
        <p className="muted">Everything in the app works offline once you've signed in. Only entering an invite code needs a connection.</p>
        <button className="btn primary" onClick={load}>Try again</button>
      </div>
    )
  if (state.kind === 'out') return <CodeEntry onJoined={(me) => { void db.meta.put({ key: 'login', value: me }); setState({ kind: 'in', me }) }} />

  const me = state.me
  const activeHouseholdId = me.households.some((h) => h.id === active) ? (active as string) : (me.households[0]?.id ?? '')
  const signOut = async () => { await logout(); await wipeAll(db); setState({ kind: 'out' }) }
  const signedOut = () => setState({ kind: 'out' })
  const setActiveHouseholdId = (id: string) => { localStorage.setItem(ACTIVE_KEY, id); setActive(id) }
  return (
    <SessionContext.Provider value={{ ...me, db, signOut, signedOut, refresh: load, activeHouseholdId, setActiveHouseholdId }}>
      {children}
    </SessionContext.Provider>
  )
}
