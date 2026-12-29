export type RegisterSW = (opts: {
  immediate?: boolean
  onNeedRefresh?: () => void
  onRegisteredSW?: (url: string, registration: { update: () => Promise<void> } | undefined) => void
}) => (reloadPage?: boolean) => Promise<void>

export type UpdaterState = { updateAvailable: boolean }

/**
 * Keeps the app current. A new version downloads in the background; the person is offered it, and it is
 * otherwise used the next time the app opens. Where there is no service worker (plain http, development) nothing happens.
 */
export function createUpdater(deps: { register: RegisterSW | undefined; reload: () => void }) {
  let state: UpdaterState = { updateAvailable: false }
  const listeners = new Set<() => void>()
  let registration: { update: () => Promise<void> } | undefined
  let updateSW: ((reloadPage?: boolean) => Promise<void>) | undefined
  let stop: (() => void) | undefined

  const set = (patch: Partial<UpdaterState>) => { state = { ...state, ...patch }; listeners.forEach((fn) => fn()) }

  async function checkForUpdate(): Promise<void> {
    try { await registration?.update() } catch { /* offline: try again next time */ }
  }

  return {
    store: {
      get: () => state,
      subscribe(fn: () => void) { listeners.add(fn); return () => { listeners.delete(fn) } },
    },
    checkForUpdate,
    init() {
      if (!deps.register) return
      updateSW = deps.register({
        immediate: true,
        onNeedRefresh: () => set({ updateAvailable: true }),
        onRegisteredSW: (_url, reg) => { registration = reg; void checkForUpdate() },
      })
      const onVisible = () => { if (document.visibilityState !== 'hidden') void checkForUpdate() }
      const onOnline = () => { void checkForUpdate() }
      document.addEventListener('visibilitychange', onVisible)
      window.addEventListener('online', onOnline)
      stop = () => { document.removeEventListener('visibilitychange', onVisible); window.removeEventListener('online', onOnline) }
    },
    /** Switches to the waiting version and reloads. */
    async applyUpdate(): Promise<void> { await updateSW?.(true) },
    reload: deps.reload,
    dispose() { stop?.(); stop = undefined },
  }
}

export type Updater = ReturnType<typeof createUpdater>
