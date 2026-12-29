import { render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPoller } from '../../src/client/sync/polling'
import { SyncContext } from '../../src/client/sync/SyncProvider'
import { usePolling } from '../../src/client/sync/usePolling'
import type { SyncEngine, SyncResult } from '../../src/client/sync/engine'

const NOTHING: SyncResult = { ok: true, sent: 0, pulled: 0 }
const SOMETHING: SyncResult = { ok: true, sent: 0, pulled: 3 }
const S = 1000

function setVisibility(state: 'visible' | 'hidden') {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state })
  document.dispatchEvent(new Event('visibilitychange'))
}
function setOnline(online: boolean) {
  Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => online })
  window.dispatchEvent(new Event(online ? 'online' : 'offline'))
}

beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }); setVisibility('visible'); setOnline(true) })
afterEach(() => { vi.useRealTimers(); setVisibility('visible'); setOnline(true) })

describe('createPoller', () => {
  it('waits 30 s, then 60, 120, 240 and 300 s while nothing changes, and stays at 5 minutes', async () => {
    const sync = vi.fn(async () => NOTHING)
    const p = createPoller({ sync }); p.start()
    const waits: number[] = []
    let last = 0
    for (const expected of [30, 60, 120, 240, 300, 300, 300]) {
      await vi.advanceTimersByTimeAsync((expected - 1) * S)
      expect(sync).toHaveBeenCalledTimes(waits.length) // not yet
      await vi.advanceTimersByTimeAsync(1 * S)
      waits.push(expected); last = sync.mock.calls.length
      expect(last).toBe(waits.length)
    }
    p.stop()
  })

  it('goes back to 30 s as soon as something arrives from someone else', async () => {
    const results = [NOTHING, NOTHING, NOTHING, SOMETHING, NOTHING]
    const sync = vi.fn(async () => results.shift() ?? NOTHING)
    const p = createPoller({ sync }); p.start()
    await vi.advanceTimersByTimeAsync((30 + 60 + 120) * S) // three quiet polls, the next wait is 240
    expect(sync).toHaveBeenCalledTimes(3)
    await vi.advanceTimersByTimeAsync(240 * S) // the poll that finds a change
    expect(sync).toHaveBeenCalledTimes(4)
    await vi.advanceTimersByTimeAsync(29 * S)
    expect(sync).toHaveBeenCalledTimes(4)
    await vi.advanceTimersByTimeAsync(1 * S) // back to 30 s
    expect(sync).toHaveBeenCalledTimes(5)
    p.stop()
  })

  it('treats a failed sync as a quiet one and backs off', async () => {
    const sync = vi.fn(async (): Promise<SyncResult> => ({ ok: false, reason: 'offline' }))
    const p = createPoller({ sync }); p.start()
    await vi.advanceTimersByTimeAsync(30 * S); expect(sync).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(59 * S); expect(sync).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1 * S); expect(sync).toHaveBeenCalledTimes(2)
    p.stop()
  })

  it('never starts a second sync while one is still running', async () => {
    let finish!: (r: SyncResult) => void
    const sync = vi.fn(() => new Promise<SyncResult>((r) => { finish = r }))
    const p = createPoller({ sync }); p.start()
    await vi.advanceTimersByTimeAsync(30 * S)
    expect(sync).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(600 * S)
    expect(sync).toHaveBeenCalledTimes(1)
    expect(vi.getTimerCount()).toBe(0)
    finish(NOTHING)
    await vi.advanceTimersByTimeAsync(60 * S)
    expect(sync).toHaveBeenCalledTimes(2)
    p.stop()
  })

  it('stops every timer when the page is hidden and starts again from 30 s when it is back', async () => {
    const sync = vi.fn(async () => NOTHING)
    const p = createPoller({ sync }); p.start()
    expect(vi.getTimerCount()).toBe(1)
    setVisibility('hidden')
    expect(vi.getTimerCount()).toBe(0)
    await vi.advanceTimersByTimeAsync(3600 * S)
    expect(sync).not.toHaveBeenCalled()
    setVisibility('visible')
    expect(vi.getTimerCount()).toBe(1)
    await vi.advanceTimersByTimeAsync(30 * S)
    expect(sync).toHaveBeenCalledTimes(1)
    p.stop()
  })

  it('stops every timer while offline and starts again when the network returns', async () => {
    const sync = vi.fn(async () => NOTHING)
    const p = createPoller({ sync }); p.start()
    setOnline(false)
    expect(vi.getTimerCount()).toBe(0)
    await vi.advanceTimersByTimeAsync(3600 * S)
    expect(sync).not.toHaveBeenCalled()
    setOnline(true)
    await vi.advanceTimersByTimeAsync(30 * S)
    expect(sync).toHaveBeenCalledTimes(1)
    p.stop()
  })

  it('does nothing before it is started, after it is stopped, and starting twice does not double it', async () => {
    const sync = vi.fn(async () => NOTHING)
    const p = createPoller({ sync })
    await vi.advanceTimersByTimeAsync(60 * S)
    expect(sync).not.toHaveBeenCalled()
    p.start(); p.start()
    expect(vi.getTimerCount()).toBe(1)
    await vi.advanceTimersByTimeAsync(30 * S)
    expect(sync).toHaveBeenCalledTimes(1)
    p.stop()
    expect(vi.getTimerCount()).toBe(0)
    await vi.advanceTimersByTimeAsync(3600 * S)
    expect(sync).toHaveBeenCalledTimes(1)
    setVisibility('hidden'); setVisibility('visible'); setOnline(false); setOnline(true)
    expect(vi.getTimerCount()).toBe(0) // a stopped poller ignores page events
  })
})

describe('usePolling', () => {
  const engine = (syncNow: SyncEngine['syncNow']) => ({ syncNow, status$: {} as never, start() {}, stop() {} }) as SyncEngine
  function Probe() { usePolling(); return null }

  it('polls only while the screen is open', async () => {
    const syncNow = vi.fn(async () => NOTHING)
    const view = render(<SyncContext.Provider value={{ engine: engine(syncNow), householdId: 'h1' }}><Probe /></SyncContext.Provider>)
    await vi.advanceTimersByTimeAsync(30 * S)
    expect(syncNow).toHaveBeenCalledWith('h1')
    expect(syncNow).toHaveBeenCalledTimes(1)
    view.unmount()
    expect(vi.getTimerCount()).toBe(0)
    await vi.advanceTimersByTimeAsync(3600 * S)
    expect(syncNow).toHaveBeenCalledTimes(1)
  })

  it('does nothing outside the sync provider (so screens still render in isolation)', () => {
    expect(() => render(<Probe />).unmount()).not.toThrow()
    expect(vi.getTimerCount()).toBe(0)
  })
})
