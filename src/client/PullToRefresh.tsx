import { useRef, useState, type ReactNode } from 'react'

const THRESHOLD = 70

/**
 * Pull down from the top of the page to refresh. An installed iPhone app has no browser
 * pull-to-refresh, so the app provides its own.
 */
export function PullToRefresh({ onRefresh, children }: { onRefresh: () => Promise<unknown> | void; children: ReactNode }) {
  const startY = useRef<number | null>(null)
  const [message, setMessage] = useState<string | null>(null)

  const begin = (y: number) => { startY.current = window.scrollY <= 0 ? y : null }
  const finish = async (y: number) => {
    const from = startY.current
    startY.current = null
    if (from === null || y - from < THRESHOLD) return
    setMessage('Refreshing…')
    try { await onRefresh() } finally {
      setMessage('Updated just now')
      setTimeout(() => setMessage(null), 2000)
    }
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
