import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createUpdater, type RegisterSW } from '../../src/client/update/updater'
import { UpdateBanner, UpdateGate } from '../../src/client/update/UpdateScreens'
import type { SyncStatus } from '../../src/client/sync/status'

beforeEach(() => sessionStorage.clear())

function fakeSW() {
  const handlers: { onNeedRefresh?: () => void; onRegisteredSW?: (url: string, reg: { update: () => Promise<void> }) => void } = {}
  const update = vi.fn(async () => {})
  const updateSW = vi.fn(async () => {})
  const register = vi.fn((opts: typeof handlers) => { Object.assign(handlers, opts); opts.onRegisteredSW?.('/sw.js', { update }); return updateSW }) as unknown as RegisterSW
  return { register, handlers, update, updateSW }
}

describe('updater', () => {
  it('knows when a new version is waiting', () => {
    const sw = fakeSW()
    const updater = createUpdater({ register: sw.register, reload: vi.fn() })
    updater.init()
    expect(updater.store.get().updateAvailable).toBe(false)
    sw.handlers.onNeedRefresh!()
    expect(updater.store.get().updateAvailable).toBe(true)
  })

  it('checks for a new version on open, on coming back to the app and on reconnecting', async () => {
    const sw = fakeSW()
    const updater = createUpdater({ register: sw.register, reload: vi.fn() })
    updater.init()
    await vi.waitFor(() => expect(sw.update).toHaveBeenCalledTimes(1))
    document.dispatchEvent(new Event('visibilitychange'))
    await vi.waitFor(() => expect(sw.update).toHaveBeenCalledTimes(2))
    window.dispatchEvent(new Event('online'))
    await vi.waitFor(() => expect(sw.update).toHaveBeenCalledTimes(3))
    updater.dispose()
  })

  it('does nothing without a service worker (plain http or a development build)', async () => {
    const updater = createUpdater({ register: undefined, reload: vi.fn() })
    expect(() => updater.init()).not.toThrow()
    await expect(updater.checkForUpdate()).resolves.toBeUndefined()
  })
})

describe('update banner', () => {
  it('offers an update when one is waiting, and applies it on request', () => {
    const sw = fakeSW()
    const updater = createUpdater({ register: sw.register, reload: vi.fn() })
    updater.init()
    const { container } = render(<UpdateBanner updater={updater} />)
    expect(container.textContent).toBe('')
    sw.handlers.onNeedRefresh!()
    return waitFor(() => screen.getByText(/update available/i)).then(() => {
      fireEvent.click(screen.getByRole('button', { name: /^update$/i }))
      expect(sw.updateSW).toHaveBeenCalledWith(true)
    })
  })
})

const status = (over: Partial<SyncStatus>): SyncStatus => ({ state: 'synced', waiting: 0, lastSync: null, lastError: null, ...over })

describe('required update', () => {
  const setup = (s: SyncStatus) => {
    const sw = fakeSW()
    const reload = vi.fn()
    const retry = vi.fn()
    const updater = createUpdater({ register: sw.register, reload })
    updater.init()
    render(<UpdateGate updater={updater} status={s} onRetry={retry}><p>the app</p></UpdateGate>)
    return { sw, reload, retry, updater }
  }

  it('lets the app run normally while up to date', () => {
    setup(status({ state: 'synced' }))
    expect(screen.getByText('the app')).toBeTruthy()
  })

  it('never forces an update while offline', () => {
    setup(status({ state: 'offline', waiting: 2 }))
    expect(screen.getByText('the app')).toBeTruthy()
  })

  it('waits until the waiting changes have been sent', () => {
    setup(status({ state: 'update_required', waiting: 2 }))
    expect(screen.getByText('the app')).toBeTruthy()
    expect(screen.queryByText(/update now/i)).toBeNull()
  })

  it('shows Update now when the app is too old, and applies a waiting update when pressed', async () => {
    const { sw } = setup(status({ state: 'update_required' }))
    expect(screen.queryByText('the app')).toBeNull()
    sw.handlers.onNeedRefresh!()
    fireEvent.click(await screen.findByRole('button', { name: /update now/i }))
    await waitFor(() => expect(sw.updateSW).toHaveBeenCalledWith(true))
    expect(sessionStorage.getItem('updateAttempted')).toBe('1')
  })

  it('reloads once when no update was found', async () => {
    const { reload } = setup(status({ state: 'update_required' }))
    fireEvent.click(screen.getByRole('button', { name: /update now/i }))
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1))
  })

  it('after a reload that did not help, says to close and reopen, and never reloads again by itself', async () => {
    sessionStorage.setItem('updateAttempted', '1')
    const { reload, retry } = setup(status({ state: 'update_required' }))
    expect(screen.getByText(/close and reopen the app/i)).toBeTruthy()
    expect(screen.queryByRole('button', { name: /update now/i })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /retry/i }))
    expect(retry).toHaveBeenCalledTimes(1)
    expect(reload).not.toHaveBeenCalled()
  })

  it('forgets the attempt once a sync has really worked again', () => {
    sessionStorage.setItem('updateAttempted', '1')
    setup(status({ state: 'synced', lastSync: 1_800_000_000_000 }))
    expect(sessionStorage.getItem('updateAttempted')).toBeNull()
  })

  it('keeps the attempt while the app has not synced yet, since a fresh page starts out looking synced', () => {
    sessionStorage.setItem('updateAttempted', '1')
    setup(status({ state: 'synced', lastSync: null }))
    expect(sessionStorage.getItem('updateAttempted')).toBe('1')
  })
})
