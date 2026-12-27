import { useRef, useState, type ReactNode } from 'react'

const THRESHOLD = 70

/**
 * Pull down from the top of the page to refresh. An installed iPhone app has no browser
 * pull-to-refresh, so the app provides its own.
 */
export function PullToRefresh({ onRefresh, children }: { onRefresh: () => Promise<{ ok: boolean } | void> | void; children: ReactNode }) {
  const startY = useRef<number | null>(null)
  const [message, setMessage] = useState<string | null>(null)

  const begin = (y: number) => { startY.current = window.scrollY <= 0 ? y : null }
  const finish = async (y: number) => {
    const from = startY.current
    startY.current = null
    if (from === null || y - from < THRESHOLD) return
    setMessage('Refreshing…')
    let ok = true
    try { const result = await onRefresh(); ok = result?.ok !== false } catch { ok = false }
    setMessage(ok ? 'Updated just now' : 'Could not refresh. Your changes are safe and will be sent later.')
    setTimeout(() => setMessage(null), 2000)
  }

  return (
    <div
      onTouchStart={(e) => begin(e.touches[0].clientY)}
      onTouchEnd={(e) => void finish(e.changedTouches[0].clientY)}
      onTouchCancel={() => { startY.current = null }}
    >
      {message && <p className="muted" role="status">{message}</p>}
      {children}
    </div>
  )
}
