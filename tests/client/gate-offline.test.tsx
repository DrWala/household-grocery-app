import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Gate } from '../../src/client/auth/Gate'
import { useSession } from '../../src/client/auth/session'
import { GroceryDb } from '../../src/client/db/db'
import { mutate } from '../../src/client/db/mutate'
import { PullToRefresh } from '../../src/client/PullToRefresh'
import { householdLabel, SyncStatusView } from '../../src/client/SyncStatus'

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const stubFetch = (impl: (url: string, init?: RequestInit) => Response | Promise<Response>) => vi.stubGlobal('fetch', vi.fn(async (url: string | URL, init?: RequestInit) => impl(String(url), init)))
const ME = { user: { id: 'u1', name: 'Sam' }, households: [{ id: 'h1', name: 'Our home' }, { id: 'h2', name: 'Weekend flat' }] }

let db: GroceryDb
let n = 0
beforeEach(() => { db = new GroceryDb(`gate-${++n}-${Math.random()}`) })

function Who() {
  const s = useSession()
  return <><p>Hello {s.user.name}</p><button onClick={() => void s.signOut()}>Sign out</button></>
}

describe('Gate offline', () => {
  it('remembers who is logged in', async () => {
    stubFetch(() => json(200, ME))
    render(<Gate db={db}><Who /></Gate>)
    await screen.findByText('Hello Sam')
    expect((await db.meta.get('login'))!.value).toEqual(ME)
  })

  it('opens the app with the remembered login when the server cannot be reached', async () => {
    await db.meta.put({ key: 'login', value: ME })
    stubFetch(() => { throw new TypeError('offline') })
    render(<Gate db={db}><Who /></Gate>)
    expect(await screen.findByText('Hello Sam')).toBeTruthy()
  })

  it('opens the app with the remembered login when the server is having trouble', async () => {
    await db.meta.put({ key: 'login', value: ME })
    stubFetch(() => new Response('oops', { status: 500 }))
    render(<Gate db={db}><Who /></Gate>)
    expect(await screen.findByText('Hello Sam')).toBeTruthy()
  })

  it('shows the retry screen, with a note about offline, when there is no remembered login', async () => {
    stubFetch(() => { throw new TypeError('offline') })
    render(<Gate db={db}><Who /></Gate>)
    expect(await screen.findByRole('button', { name: /try again/i })).toBeTruthy()
    expect(screen.getByText(/works offline/i)).toBeTruthy()
  })

  it('deletes local data and asks for a code when the server says the login is over', async () => {
    await db.meta.put({ key: 'login', value: ME })
    await mutate(db, 'h1', 'u1', [{ id: 'o', v: 1, table: 'places', rowId: 'p1', kind: 'upsert', fields: { name: 'A' }, ts: 1 }])
    stubFetch((url) => (url === '/api/me' ? json(401, { error: 'unauthenticated' }) : json(200, {})))
    render(<Gate db={db}><Who /></Gate>)
    expect(await screen.findByLabelText(/code/i)).toBeTruthy()
    expect(await db.places.count()).toBe(0)
    expect(await db.outbox.count()).toBe(0)
    expect(await db.meta.get('login')).toBeUndefined()
  })

  it('deletes a household\'s local data when the person is no longer in it', async () => {
    await db.meta.put({ key: 'login', value: ME })
    await mutate(db, 'h1', 'u1', [{ id: 'o1', v: 1, table: 'places', rowId: 'p1', kind: 'upsert', fields: { name: 'Mine' }, ts: 1 }])
    await mutate(db, 'h2', 'u1', [{ id: 'o2', v: 1, table: 'places', rowId: 'p2', kind: 'upsert', fields: { name: 'Flat' }, ts: 1 }])
    stubFetch(() => json(200, { ...ME, households: [ME.households[0]] }))
    render(<Gate db={db}><Who /></Gate>)
    await screen.findByText('Hello Sam')
    await waitFor(async () => expect(await db.places.get('p2')).toBeUndefined())
    expect(await db.places.get('p1')).toBeDefined()
  })

  it('signs out on the server, then deletes everything local', async () => {
    stubFetch(() => json(200, ME))
    render(<Gate db={db}><Who /></Gate>)
    await screen.findByText('Hello Sam')
    await mutate(db, 'h1', 'u1', [{ id: 'o', v: 1, table: 'places', rowId: 'p1', kind: 'upsert', fields: { name: 'A' }, ts: 1 }])
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }))
    expect(await screen.findByLabelText(/code/i)).toBeTruthy()
    expect(vi.mocked(fetch).mock.calls.some(([u]) => String(u) === '/api/logout')).toBe(true)
    expect(await db.places.count()).toBe(0)
    expect(await db.meta.count()).toBe(0)
  })
})

describe('Gate refresh', () => {
  it('drops a household the server no longer lists and moves to the one that is left', async () => {
    let households = ME.households
    stubFetch(() => json(200, { ...ME, households }))
    function Active() {
      const s = useSession()
      return <><p>Active {s.activeHouseholdId}</p><button onClick={s.refresh}>Reload me</button></>
    }
    localStorage.setItem('activeHousehold', 'h2')
    render(<Gate db={db}><Active /></Gate>)
    await screen.findByText('Active h2')
    households = [ME.households[0]]
    fireEvent.click(screen.getByRole('button', { name: 'Reload me' }))
    expect(await screen.findByText('Active h1')).toBeTruthy()
    localStorage.removeItem('activeHousehold')
  })
})

describe('SyncStatusView', () => {
  const view = (status: Partial<Parameters<typeof SyncStatusView>[0]['status']>) =>
    render(<SyncStatusView status={{ state: 'synced', waiting: 0, lastSync: null, lastError: null, ...status }} onRefresh={() => {}} />)
  it('shows a small count on the corner dot while changes are waiting, and none when nothing is', () => {
    view({ state: 'syncing', waiting: 3 })
    expect(screen.getByLabelText(/Syncing…, 3 changes waiting/)).toBeTruthy()
    expect(screen.getByText('3').className).toContain('sync-count')
  })
  it('has no count on the dot when nothing is waiting', () => {
    view({ state: 'synced', waiting: 0 })
    expect(document.querySelector('.sync-count')).toBeNull()
  })

  it.each([
    [{ state: 'synced' as const }, /^Synced$/],
    [{ state: 'syncing' as const }, /Syncing…/],
    [{ state: 'offline' as const, waiting: 0 }, /^Offline$/],
    [{ state: 'offline' as const, waiting: 1 }, /Offline, 1 change waiting/],
    [{ state: 'offline' as const, waiting: 3 }, /Offline, 3 changes waiting/],
    [{ state: 'error' as const, lastError: 'x' }, /Problem: tap for details/],
    [{ state: 'update_required' as const }, /Update needed/],
  ])('says the right thing for %j', (status, text) => {
    view(status)
    expect(screen.getByText(text)).toBeTruthy()
  })

  it('links a problem to the diagnostics screen', () => {
    view({ state: 'error' })
    expect(screen.getByRole('link', { name: /tap for details/i }).getAttribute('href')).toBe('#/diagnostics')
  })

  it('takes no row while all is well: a small dot you can tap to refresh', () => {
    const onRefresh = vi.fn()
    const { container } = render(<SyncStatusView status={{ state: 'synced', waiting: 0, lastSync: null, lastError: null }} onRefresh={onRefresh} />)
    expect(container.querySelector('.status')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /refresh/i }))
    expect(onRefresh).toHaveBeenCalledTimes(1)
    expect(screen.getByText('Synced')).toBeTruthy() // still there for screen readers
  })
  it.each(['offline', 'error', 'update_required', 'signed_out'] as const)('shows the full bar with words when %s', (state) => {
    const { container } = render(<SyncStatusView status={{ state, waiting: 2, lastSync: null, lastError: null }} onRefresh={() => {}} />)
    expect(container.querySelector('.status')).not.toBeNull()
  })
  it('shows the household name only for someone in more than one household', () => {
    const hs = [{ id: 'a', name: 'Our home' }, { id: 'b', name: 'Weekend flat' }]
    expect(householdLabel(hs, 'a')).toBe('Our home')
    expect(householdLabel([hs[0]], 'a')).toBeUndefined()
  })

  it('has a Refresh button', () => {
    const onRefresh = vi.fn()
    render(<SyncStatusView status={{ state: 'synced', waiting: 0, lastSync: null, lastError: null }} onRefresh={onRefresh} />)
    fireEvent.click(screen.getByRole('button', { name: /refresh/i }))
    expect(onRefresh).toHaveBeenCalledTimes(1)
  })
})

describe('PullToRefresh', () => {
  const pull = (el: HTMLElement, from: number, to: number) => {
    fireEvent.touchStart(el, { touches: [{ clientY: from }] })
    fireEvent.touchMove(el, { touches: [{ clientY: to }] })
    fireEvent.touchEnd(el, { changedTouches: [{ clientY: to }] })
  }
  const setup = () => {
    const onRefresh = vi.fn(async () => {})
    render(<PullToRefresh onRefresh={onRefresh}><p>content</p></PullToRefresh>)
    return { onRefresh, el: screen.getByText('content').parentElement as HTMLElement }
  }

  it('refreshes once after a long pull down from the top', async () => {
    const { onRefresh, el } = setup()
    await act(async () => pull(el, 100, 200))
    expect(onRefresh).toHaveBeenCalledTimes(1)
  })

  it('ignores a short pull', async () => {
    const { onRefresh, el } = setup()
    await act(async () => pull(el, 100, 140))
    expect(onRefresh).not.toHaveBeenCalled()
  })

  it('ignores a pull when the page is not at the top', async () => {
    Object.defineProperty(window, 'scrollY', { value: 120, configurable: true })
    try {
      const { onRefresh, el } = setup()
      await act(async () => pull(el, 100, 220))
      expect(onRefresh).not.toHaveBeenCalled()
    } finally {
      Object.defineProperty(window, 'scrollY', { value: 0, configurable: true })
    }
  })

  it('does not claim success when the refresh failed', async () => {
    const onRefresh = vi.fn(async () => ({ ok: false }))
    render(<PullToRefresh onRefresh={onRefresh}><p>content</p></PullToRefresh>)
    await act(async () => pull(screen.getByText('content').parentElement as HTMLElement, 100, 200))
    expect(await screen.findByText(/could not refresh/i)).toBeTruthy()
    expect(screen.queryByText(/updated just now/i)).toBeNull()
  })

  it('ignores an upward drag', async () => {
    const { onRefresh, el } = setup()
    await act(async () => pull(el, 300, 100))
    expect(onRefresh).not.toHaveBeenCalled()
  })
})
