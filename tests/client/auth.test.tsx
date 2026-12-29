import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { CodeEntry } from '../../src/client/auth/CodeEntry'
import { Gate } from '../../src/client/auth/Gate'
import { Join } from '../../src/client/auth/Join'
import { useSession } from '../../src/client/auth/session'
import { GroceryDb } from '../../src/client/db/db'

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const stubFetch = (impl: (url: string, init?: RequestInit) => Response | Promise<Response>) => {
  const f = vi.fn(async (url: string | URL, init?: RequestInit) => impl(String(url), init))
  vi.stubGlobal('fetch', f)
  return f
}
const ME = { user: { id: 'u1', name: 'Sam' }, households: [{ id: 'h1', name: 'Our home' }, { id: 'h2', name: 'Weekend flat' }] }

describe('Join page', () => {
  it('makes no network call when it loads, so it cannot use up the code', () => {
    const f = stubFetch(() => json(200, {}))
    render(<Join code="K7QM-X2PA-R9T" />)
    expect(f).not.toHaveBeenCalled()
    expect(screen.getByText('K7QM-X2PA-R9T')).toBeTruthy()
    expect(screen.getByRole('heading', { name: /Add the app to your Home Screen/i })).toBeTruthy()
    expect(screen.getByRole('button', { name: /continue in the browser/i })).toBeTruthy()
  })

  it('explains what to do when the link has no code', () => {
    render(<Join code="" />)
    expect(screen.getByText(/no code/i)).toBeTruthy()
  })
})

describe('CodeEntry', () => {
  it('sends the code normalized: upper case, no spaces or hyphens', async () => {
    const f = stubFetch(() => json(200, ME))
    render(<CodeEntry onJoined={() => {}} />)
    fireEvent.change(screen.getByLabelText(/code/i), { target: { value: ' abcd efgh-jkm ' } })
    fireEvent.click(screen.getByRole('button', { name: /^join/i }))
    await waitFor(() => expect(f).toHaveBeenCalledTimes(1))
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('/api/join')
    expect(init.method).toBe('POST')
    expect(JSON.parse(String(init.body)).code).toBe('ABCDEFGHJKM')
  })

  it('does not call the server for a code with impossible characters', async () => {
    const f = stubFetch(() => json(200, ME))
    render(<CodeEntry onJoined={() => {}} />)
    fireEvent.change(screen.getByLabelText(/code/i), { target: { value: 'ABCD-EFGH-JK0' } })
    fireEvent.click(screen.getByRole('button', { name: /^join/i }))
    expect(await screen.findByText(/check the code/i)).toBeTruthy()
    expect(f).not.toHaveBeenCalled()
  })

  it.each([
    ['used', /already used/i],
    ['expired', /expired.*ask for a new one/i],
    ['cancelled', /cancelled.*ask for a new one/i],
    ['invalid', /check the code/i],
    ['rate_limited', /too many tries/i],
  ])('explains a %s code in plain words', async (reason, message) => {
    stubFetch(() => json(reason === 'rate_limited' ? 429 : 400, { error: reason }))
    render(<CodeEntry onJoined={() => {}} />)
    fireEvent.change(screen.getByLabelText(/code/i), { target: { value: 'ABCD-EFGH-JKM' } })
    fireEvent.click(screen.getByRole('button', { name: /^join/i }))
    expect(await screen.findByText(message)).toBeTruthy()
  })

  it('does not blame the code when the server itself fails', async () => {
    stubFetch(() => new Response('oops', { status: 500 }))
    render(<CodeEntry onJoined={() => {}} />)
    fireEvent.change(screen.getByLabelText(/code/i), { target: { value: 'ABCD-EFGH-JKM' } })
    fireEvent.click(screen.getByRole('button', { name: /^join/i }))
    expect(await screen.findByText(/something went wrong/i)).toBeTruthy()
    expect(screen.queryByText(/check the code/i)).toBeNull()
  })

  it('tells the person when the server cannot be reached', async () => {
    stubFetch(() => { throw new TypeError('offline') })
    render(<CodeEntry onJoined={() => {}} />)
    fireEvent.change(screen.getByLabelText(/code/i), { target: { value: 'ABCD-EFGH-JKM' } })
    fireEvent.click(screen.getByRole('button', { name: /^join/i }))
    expect(await screen.findByText(/connect/i)).toBeTruthy()
  })
})

function Who() {
  const s = useSession()
  return <p>Hello {s.user.name}: {s.households.map((h) => h.name).join(', ')}</p>
}

describe('Gate', () => {
  it('shows code entry when not logged in', async () => {
    stubFetch(() => json(401, { error: 'unauthenticated' }))
    render(<Gate><Who /></Gate>)
    expect(await screen.findByLabelText(/code/i)).toBeTruthy()
  })

  it('shows the app with the real households when logged in', async () => {
    stubFetch(() => json(200, ME))
    render(<Gate><Who /></Gate>)
    expect(await screen.findByText('Hello Sam: Our home, Weekend flat')).toBeTruthy()
  })

  it('offers a retry when the server is unreachable and nobody has logged in on this phone', async () => {
    stubFetch(() => { throw new TypeError('offline') })
    render(<Gate db={new GroceryDb(`fresh-${Math.random()}`)}><Who /></Gate>)
    expect(await screen.findByRole('button', { name: /try again/i })).toBeTruthy()
  })
})
