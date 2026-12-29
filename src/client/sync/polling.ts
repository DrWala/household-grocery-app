import type { SyncResult } from './engine'

const FIRST_MS = 30_000
const MAX_MS = 300_000

/**
 * Gentle checking for other people's changes while a list is on screen (spec 6.1.6).
 * The first check comes 30 seconds after it starts; while nothing new arrives each wait doubles up to 5 minutes, and
 * anything arriving brings it back to 30 seconds. It never runs while the page is hidden or the phone is offline, and
 * it never starts a check while one is still running. This file and `usePolling.ts` are all there is to polling:
 * deleting both and their two calls in the screens takes it out again.
 */
export function createPoller(deps: { sync: () => Promise<SyncResult> }): { start(): void; stop(): void } {
  let running = false
  let busy = false
  let delay = FIRST_MS
  let timer: ReturnType<typeof setTimeout> | undefined

  const allowed = () => document.visibilityState !== 'hidden' && navigator.onLine !== false
  const clear = () => { clearTimeout(timer); timer = undefined }
  const schedule = () => {
    clear()
    if (running && !busy && allowed()) timer = setTimeout(() => { void check() }, delay)
  }

  async function check() {
    timer = undefined
    if (!running || !allowed()) return
    busy = true
    let changed = false
    try {
      const result = await deps.sync()
      changed = result.ok && result.pulled > 0
    } catch { /* a failed check is just a quiet one */ }
    busy = false
    delay = changed ? FIRST_MS : Math.min(delay * 2, MAX_MS)
    schedule()
  }

  // Coming back (or reconnecting) starts again from the short wait; going away stops everything.
  const onPageChange = () => {
    if (!running) return
    if (!allowed()) { clear(); return }
    if (!busy && timer === undefined) { delay = FIRST_MS; schedule() }
  }

  return {
    start() {
      if (running) return
      running = true
      delay = FIRST_MS
      document.addEventListener('visibilitychange', onPageChange)
      window.addEventListener('online', onPageChange)
      window.addEventListener('offline', onPageChange)
      schedule()
    },
    stop() {
      running = false
      clear()
      document.removeEventListener('visibilitychange', onPageChange)
      window.removeEventListener('online', onPageChange)
      window.removeEventListener('offline', onPageChange)
    },
  }
}
