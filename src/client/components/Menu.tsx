import { useEffect, useState } from 'react'
import { go } from '../router'

/** The Menu button and its drawer: where Inventory and Settings live, since they are rarely needed and take no room on the other screens. */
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
      <button className="btn small ghost menu-btn" aria-haspopup="true" aria-expanded={open} onClick={() => setOpen(true)}>Menu</button>
      {open && (
        <>
          <div className="drawer-backdrop" onClick={() => setOpen(false)} />
          <nav className="drawer" aria-label="Menu">
            <button className="btn big" onClick={() => to('inventory')}>Inventory</button>
            <button className="btn big" onClick={() => to('settings')}>Settings</button>
            <button className="btn big ghost" onClick={() => setOpen(false)}>Close menu</button>
          </nav>
        </>
      )}
    </>
  )
}
