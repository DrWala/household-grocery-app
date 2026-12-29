import type { GroceryDb } from '../db/db'
import { logEvent } from './events'

/** Only the kind of error is kept. Messages can contain whatever the code interpolated, so they are never sent. */
function describe(reason: unknown): { name: string } {
  return { name: reason instanceof Error ? reason.name : 'NonError' }
}

/** Records errors nobody caught, so a problem on a phone can be found later. Returns a function that switches it off. */
export function installErrorCapture(db: GroceryDb): () => void {
  const onError = (e: ErrorEvent) => void logEvent(db, 'error', 'client.error', { ...describe(e.error ?? e.message), where: 'window' })
  const onRejection = (e: Event) => void logEvent(db, 'error', 'client.error', { ...describe((e as PromiseRejectionEvent).reason), where: 'promise' })
  window.addEventListener('error', onError)
  window.addEventListener('unhandledrejection', onRejection)
  return () => {
    window.removeEventListener('error', onError)
    window.removeEventListener('unhandledrejection', onRejection)
  }
}
