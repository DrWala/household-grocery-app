import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { SessionContext } from '../../src/client/auth/session'
import { Settings } from '../../src/client/screens/Settings'
import { AppProvider } from '../../src/client/store'

const session = (signOut = vi.fn(async () => {})) => ({
  user: { id: 'u1', name: 'Sam' },
  households: [{ id: 'h1', name: 'Our home' }, { id: 'h2', name: 'Weekend flat' }],
  signOut,
})
const renderSettings = (s = session()) =>
  render(<SessionContext.Provider value={s}><AppProvider><Settings /></AppProvider></SessionContext.Provider>)

it('shows who is signed in and the real households', () => {
  renderSettings()
  expect(screen.getByText(/Signed in as Sam/)).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Our home' })).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Weekend flat' })).toBeTruthy()
})

it('signs out', () => {
  const s = session()
  renderSettings(s)
  fireEvent.click(screen.getByRole('button', { name: /sign out/i }))
  expect(s.signOut).toHaveBeenCalled()
})
