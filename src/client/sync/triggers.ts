import { onLocalChange } from '../db/changes'

const DEBOUNCE_MS = 300

/**
 * Wires the moments when a sync is worth doing: opening, coming back to the app, the network returning,
 * and a change a moment after it was made. There is deliberately no timer that keeps firing on its own.
 */
export function installTriggers(
  handlers: { sync: (householdId: string) => void; changed: (householdId: string) => void },
  getActive: () => string | null,
): () => void {
  const syncActive = () => { const h = getActive(); if (h) handlers.sync(h) }
  const onVisible = () => { if (document.visibilityState !== 'hidden') syncActive() }

  let timer: ReturnType<typeof setTimeout> | undefined
  const offChange = onLocalChange((householdId) => {
    handlers.changed(householdId)
    clearTimeout(timer)
    timer = setTimeout(() => handlers.sync(householdId), DEBOUNCE_MS)
  })

  document.addEventListener('visibilitychange', onVisible)
  window.addEventListener('online', syncActive)
  syncActive()

  return () => {
    clearTimeout(timer)
    offChange()
    document.removeEventListener('visibilitychange', onVisible)
    window.removeEventListener('online', syncActive)
  }
}
