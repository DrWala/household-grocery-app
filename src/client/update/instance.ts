import { registerSW } from 'virtual:pwa-register'
import { createUpdater, type RegisterSW } from './updater'

/** The app's updater. Only production builds register a service worker. */
export const updater = createUpdater({
  register: import.meta.env.PROD ? (registerSW as unknown as RegisterSW) : undefined,
  reload: () => location.reload(),
})
