import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { SessionContext, type Session } from '../../src/client/auth/session'
import { GroceryDb } from '../../src/client/db/db'
import { installErrorCapture } from '../../src/client/diagnostics/capture'
import { logEvent, sendPending } from '../../src/client/diagnostics/events'
import { detailsText } from '../../src/client/diagnostics/report'
import { Diagnostics } from '../../src/client/screens/Diagnostics'
import { createStatusStore } from '../../src/client/sync/status'
import { SyncContext } from '../../src/client/sync/SyncProvider'
import type { SyncEngine } from '../../src/client/sync/engine'
import { createUpdater } from '../../src/client/update/updater'

let db: GroceryDb
let n = 0
beforeEach(() => { db = new GroceryDb(`diag-${++n}-${Math.random()}`) })

describe('event log', () => {
  it('keeps only the newest 200 events', async () => {
    for (let i = 0; i < 250; i++) await logEvent(db, 'info', 'test.event', { n: i })
    const all = await db.events.toArray()
    expect(all).toHaveLength(200)
    expect(all.at(-1)!.details).toEqual({ n: 249 })
    expect(all[0].details).toEqual({ n: 50 })
  })

  it('never records item names, notes, invite codes or tokens', async () => {
    await logEvent(db, 'error', 'x.y', { 'item name': 'Milk powder', code: 'ABCD-EFGH-JKM', token: 'a'.repeat(40), status: 500, why: 'timeout' })
    expect((await db.events.toArray())[0].details).toEqual({ status: 500, why: 'timeout' })
  })

  it('refuses event names that are not plain labels, without throwing', async () => {
    await expect(logEvent(db, 'info', 'Milk powder bought')).resolves.toBeUndefined()
    expect(await db.events.count()).toBe(0)
  })
})

describe('error capture', () => {
  it('turns an uncaught error into a queued error event', async () => {
    const off = installErrorCapture(db)
    window.dispatchEvent(new ErrorEvent('error', { error: new TypeError('boom'), message: 'boom' }))
    await vi.waitFor(async () => expect(await db.events.count()).toBe(1))
    expect((await db.events.toArray())[0]).toMatchObject({ level: 'error', event: 'client.error', details: { name: 'TypeError' } })
    off()
  })

  it('turns an unhandled promise rejection into one too', async () => {
    const off = installErrorCapture(db)
    window.dispatchEvent(Object.assign(new Event('unhandledrejection'), { reason: new RangeError('nope') }))
    await vi.waitFor(async () => expect(await db.events.count()).toBe(1))
    expect((await db.events.toArray())[0].details).toMatchObject({ name: 'RangeError' })
    off()
  })

  it('removes exactly the listeners it added when switched off', () => {
    const add = vi.spyOn(window, 'addEventListener')
    const remove = vi.spyOn(window, 'removeEventListener')
    installErrorCapture(db)()
    for (const type of ['error', 'unhandledrejection']) {
      const added = add.mock.calls.find((c) => c[0] === type)![1]
      expect(remove.mock.calls.some((c) => c[0] === type && c[1] === added)).toBe(true)
    }
    add.mockRestore(); remove.mockRestore()
  })
})

describe('sending events', () => {
  const ok = () => vi.fn(async () => new Response(JSON.stringify({ stored: 1 }), { status: 200 }))

  it('sends warnings and errors, once, and not routine information', async () => {
    await logEvent(db, 'info', 'a.b')
    await logEvent(db, 'error', 'c.d')
    await logEvent(db, 'warn', 'e.f')
    const f = ok()
    expect(await sendPending(db, f as unknown as typeof fetch, 7)).toBe(true)
    const body = JSON.parse((f.mock.calls[0] as unknown as [string, RequestInit])[1].body as string)
    expect(body.build).toBe(7)
    expect(body.events.map((e: { event: string }) => e.event)).toEqual(['c.d', 'e.f'])
    await sendPending(db, f as unknown as typeof fetch, 7)
    expect(f).toHaveBeenCalledTimes(1) // nothing left to send
  })

  it('keeps events made offline and sends them after reconnecting', async () => {
    await logEvent(db, 'error', 'c.d')
    const down = vi.fn(async () => { throw new TypeError('offline') })
    expect(await sendPending(db, down as unknown as typeof fetch, 7)).toBe(false)
    const f = ok()
    expect(await sendPending(db, f as unknown as typeof fetch, 7)).toBe(true)
    expect(f).toHaveBeenCalledTimes(1)
  })

  it('sends a report with a summary, even for routine events', async () => {
    await logEvent(db, 'info', 'a.b')
    const f = ok()
    await sendPending(db, f as unknown as typeof fetch, 7, { report: { state: 'error', waiting: 2, lastError: 'The server answered with status 500' } })
    const body = JSON.parse((f.mock.calls[0] as unknown as [string, RequestInit])[1].body as string)
    expect(body.events.map((e: { event: string }) => e.event)).toEqual(['a.b', 'report.sent'])
    expect(body.events[1].details).toMatchObject({ state: 'error', waiting: 2 })
  })
})

describe('copied details', () => {
  it('has the build, the state and the last error, but no household or item text', () => {
    const text = detailsText({ build: 42, online: true, status: { state: 'error', waiting: 3, lastSync: 1_800_000_000_000, lastError: 'The server answered with status 500' } })
    expect(text).toContain('Build: 42')
    expect(text).toContain('Waiting changes: 3')
    expect(text).toContain('status 500')
    expect(text).not.toMatch(/household|milk|NTUC/i)
  })

  it('does not include codes or tokens that sneaked into an error', () => {
    const text = detailsText({ build: 1, online: false, status: { state: 'error', waiting: 0, lastSync: null, lastError: 'failed for ABCD-EFGH-JKM' } })
    expect(text).not.toContain('ABCD-EFGH-JKM')
  })
})

describe('Diagnostics screen', () => {
  function setup() {
    const status$ = createStatusStore()
    status$.set({ state: 'offline', waiting: 2, lastSync: 1_800_000_000_000, lastError: 'The server answered with status 500' })
    const syncNow = vi.fn(async () => ({ ok: true as const, sent: 0, pulled: 0 }))
    const engine = { syncNow, status$, start() {}, stop() {} } as unknown as SyncEngine
    const checkForUpdate = vi.spyOn(createUpdater({ register: undefined, reload() {} }), 'checkForUpdate')
    const updater = { ...createUpdater({ register: undefined, reload() {} }), checkForUpdate: async () => { checkForUpdate() } }
    const session = { user: { id: 'u1', name: 'Sam' }, households: [{ id: 'h1', name: 'Our home' }], db, activeHouseholdId: 'h1' } as unknown as Session
    render(
      <SessionContext.Provider value={session}>
        <SyncContext.Provider value={{ engine, householdId: 'h1' }}>
          <Diagnostics updater={updater} />
        </SyncContext.Provider>
      </SessionContext.Provider>,
    )
    return { syncNow, checkForUpdate }
  }

  it('keeps the link to the Phase 0 sample-data prototype here, away from the home screen', () => {
    setup()
    expect(screen.getByRole('link', { name: /phase 0 prototype/i }).getAttribute('href')).toBe('#/proto')
  })

  it('shows build, connection, last sync, waiting changes, last error and the household', () => {
    setup()
    for (const t of ['Build number', 'Online', 'Last successful sync', 'Waiting changes', 'Last error', 'Household', 'Our home', 'The server answered with status 500'])
      expect(screen.getAllByText(new RegExp(t)).length).toBeGreaterThan(0)
  })

  it('syncs and checks for updates on request', async () => {
    const { syncNow, checkForUpdate } = setup()
    fireEvent.click(screen.getByRole('button', { name: /sync now/i }))
    expect(syncNow).toHaveBeenCalledWith('h1')
    fireEvent.click(screen.getByRole('button', { name: /check for update/i }))
    await waitFor(() => expect(checkForUpdate).toHaveBeenCalled())
  })

  it('offers the details to copy and a report to send', () => {
    setup()
    expect(screen.getByRole('button', { name: /copy details/i })).toBeTruthy()
    expect(screen.getByRole('button', { name: /send report/i })).toBeTruthy()
  })
})
