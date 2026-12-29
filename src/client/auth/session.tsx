import { createContext, useContext } from 'react'
import type { Me } from '../api'
import type { GroceryDb } from '../db/db'

export type Session = Me & {
  db: GroceryDb
  signOut: () => Promise<void>
  /** The server ended this login (for example the person was removed): go back to code entry. */
  signedOut: () => void
  /** Asks the server again who this person is and which households they are in. */
  refresh: () => void
  activeHouseholdId: string
  setActiveHouseholdId: (id: string) => void
}
export const SessionContext = createContext<Session | null>(null)

export function useSession(): Session {
  const s = useContext(SessionContext)
  if (!s) throw new Error('useSession must be used inside <Gate>')
  return s
}
