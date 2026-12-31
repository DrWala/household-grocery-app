import { useEffect, useState } from 'react'
import { go } from '../router'

/** The "•••" Menu button (top right, as on iPhone) and its action sheet: where Inventory and Settings live, since they are rarely needed and take no room on the other screens. */
export function Menu() {
  const [open, setOpen] = useState(false)
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open])
  const to = (path: string) => { setOpen(false); go(path) }
  return (
    <>
      <button className="btn small ghost menu-btn" aria-label="Menu" aria-haspopup="true" aria-expanded={open} onClick={() => setOpen(true)}>•••</button>
      {open && (
        <>
          <div className="sheet-backdrop" onClick={() => setOpen(false)} />
          <nav className="sheet" aria-label="Menu">
            <div className="sheet-group">
              <button onClick={() => to('inventory')}>Inventory</button>
              <button onClick={() => to('settings')}>Settings</button>
            </div>
            <button className="sheet-cancel" onClick={() => setOpen(false)}>Cancel</button>
          </nav>
        </>
      )}
    </>
  )
}
