import { useEffect, useRef, useState, type ReactNode } from 'react'

const REVEAL = 96 // how far the row slides to show the button
const MIN_MOVE = 12

/**
 * Swipe a row left on a phone to show a red Remove button. Nothing extra is on screen until then. A mostly
 * vertical movement is a scroll and is ignored. Tapping anywhere else closes it again.
 */
export function SwipeToRemove({ label, onRemove, children }: { label: string; onRemove: () => void; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null)
  const start = useRef<{ x: number; y: number } | null>(null)
  const [open, setOpen] = useState(false)
  const [drag, setDrag] = useState<number | null>(null)

  useEffect(() => {
    if (!open) return
    const outside = (e: TouchEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('touchstart', outside)
    return () => document.removeEventListener('touchstart', outside)
  }, [open])

  const offset = drag ?? (open ? -REVEAL : 0)
  return (
    <div className={'swipe' + (open || drag !== null ? ' moving' : '')} ref={box}>
      {/* Before the row in the page, so the row covers it without needing a z-index (which would put rows above the fixed bars) */}
      <button className="swipe-remove" aria-label={`Remove ${label} from list`} aria-hidden={!open} tabIndex={open ? 0 : -1} onClick={() => { setOpen(false); onRemove() }}>Remove</button>
      <div
        className="swipe-body"
        style={{ transform: offset ? `translateX(${offset}px)` : undefined, transition: drag === null ? 'transform .15s' : 'none' }}
        onTouchStart={(e) => { start.current = { x: e.touches[0].clientX, y: e.touches[0].clientY } }}
        onTouchMove={(e) => {
          const s = start.current
          if (!s) return
          const dx = e.touches[0].clientX - s.x, dy = e.touches[0].clientY - s.y
          if (Math.abs(dx) < MIN_MOVE || Math.abs(dx) < Math.abs(dy) * 1.5) return // a scroll, not a swipe
          setDrag(Math.max(-REVEAL, Math.min(0, (open ? -REVEAL : 0) + dx)))
        }}
        onTouchEnd={() => {
          if (drag !== null) setOpen(drag < -REVEAL / 2)
          setDrag(null)
          start.current = null
        }}
        onTouchCancel={() => { setDrag(null); start.current = null }}
        // While open, the first tap on the row only closes it; it must not also tick or open the item.
        onClickCapture={(e) => { if (open) { e.stopPropagation(); e.preventDefault(); setOpen(false) } }}
      >
        {children}
      </div>
    </div>
  )
}
