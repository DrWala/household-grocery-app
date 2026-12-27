import { createContext, useContext } from 'react'
import type { Me } from '../api'

export type Session = Me & { signOut: () => Promise<void> }
export const SessionContext = createContext<Session | null>(null)

export function useSession(): Session {
  const s = useContext(SessionContext)
  if (!s) throw new Error('useSession must be used inside <Gate>')
  return s
}
