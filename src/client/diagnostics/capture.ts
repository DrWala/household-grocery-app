import type { GroceryDb } from '../db/db'
import { logEvent } from './events'

function describe(reason: unknown): { name: string; message: string } {
  if (reason instanceof Error) return { name: reason.name, message: reason.message }
  return { name: 'NonError', message: typeof reason === 'string' ? reason : '' }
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
