/** Lets the sync engine hear about local changes without the data layer knowing the engine exists. */
const listeners = new Set<(householdId: string) => void>()

export function onLocalChange(fn: (householdId: string) => void): () => void {
  listeners.add(fn)
  return () => { listeners.delete(fn) }
}

export const emitLocalChange = (householdId: string): void => listeners.forEach((fn) => fn(householdId))
