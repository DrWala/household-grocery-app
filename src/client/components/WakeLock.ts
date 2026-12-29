import { useEffect } from 'react'

type Sentinel = { release(): Promise<void> }

/** Keeps the screen on while this is mounted, where the phone allows it. Plain http and older browsers have no wake lock: then nothing happens. */
export function useWakeLock(): void {
  useEffect(() => {
    const api = (navigator as unknown as { wakeLock?: { request(type: 'screen'): Promise<Sentinel> } }).wakeLock
    if (!api) return
    let sentinel: Sentinel | undefined
    let gone = false
    const ask = async () => {
      try {
        const s = await api.request('screen')
        if (gone) void s.release().catch(() => {})
        else sentinel = s
      } catch { /* refused (low battery, not allowed): carry on without it */ }
    }
    void ask()
    // The browser drops the lock when the page is hidden; ask again when it is back.
    const onVisible = () => { if (document.visibilityState === 'visible') void ask() }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      gone = true
      document.removeEventListener('visibilitychange', onVisible)
      void sentinel?.release().catch(() => {})
    }
  }, [])
}
