import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'

/** A floating "Removed X · Undo" strip. It goes away after a few seconds, or as soon as `clear` is called (a new action). */
export function useUndo(seconds = 5, className = ''): { strip: ReactNode; offer: (message: string, onUndo: () => void | Promise<unknown>) => void; clear: () => void } {
  const [shown, setShown] = useState<{ message: string; onUndo: () => void | Promise<unknown> } | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const clear = useCallback(() => { clearTimeout(timer.current); setShown(null) }, [])
  const offer = useCallback((message: string, onUndo: () => void | Promise<unknown>) => {
    clearTimeout(timer.current)
    setShown({ message, onUndo })
    timer.current = setTimeout(() => setShown(null), seconds * 1000)
  }, [seconds])
  useEffect(() => () => clearTimeout(timer.current), [])
  const strip = shown && (
    <div className={'undo' + (className ? ` ${className}` : '')} role="status" aria-label="Removed">
      <span>{shown.message}</span>
      <button className="btn small" onClick={() => { const f = shown.onUndo; clear(); void f() }}>Undo</button>
    </div>
  )
  return { strip, offer, clear }
}
