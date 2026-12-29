import { useEffect, type ReactNode } from 'react'
import { back } from './router'

/** A bottom sheet. `actions` stay pinned to its bottom edge while the rest scrolls, so the buttons are never out of reach. */
export function Sheet({ title, onClose, children, actions }: { title: string; onClose: () => void; children: ReactNode; actions?: ReactNode }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [onClose])
  return (
    <div className="scrim" onClick={onClose}>
      <div className="sheet" role="dialog" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head">
          <h2>{title}</h2>
          <button className="btn small" onClick={onClose}>Close</button>
        </div>
        {children}
        {actions && <div className="sheet-actions">{actions}</div>}
      </div>
    </div>
  )
}

export function Top({ title, sub, backLabel = 'Back', onBack = back, right }: { title: string; sub?: string; backLabel?: string | null; onBack?: () => void; right?: ReactNode }) {
  return (
    <div className="top">
      {backLabel && <button className="btn small ghost" onClick={onBack}>← {backLabel}</button>}
      <div className="top-title">
        <h1>{title}</h1>
        {sub && <div className="muted">{sub}</div>}
      </div>
      {right}
    </div>
  )
}

export const Heading = ({ children, note }: { children: ReactNode; note?: string }) => (
  <h3 className="shop-h">{children}{note && <span className="shop-note">{note}</span>}</h3>
)
