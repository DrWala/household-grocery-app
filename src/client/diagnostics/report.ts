import type { SyncStatus } from '../sync/status'

const CODE_SHAPE = /[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{3}/g

/** Plain text a person can paste into a message. It has no household, item, person or code text. */
export function detailsText(args: { build: number; online: boolean; status: SyncStatus }): string {
  const { build, online, status } = args
  const lastSync = status.lastSync ? new Date(status.lastSync).toISOString() : 'never'
  const lastError = (status.lastError ?? 'none').replace(CODE_SHAPE, '[removed]')
  return [
    `Build: ${build}`,
    `Online: ${online ? 'yes' : 'no'}`,
    `Sync state: ${status.state}`,
    `Last successful sync: ${lastSync}`,
    `Waiting changes: ${status.waiting}`,
    `Last error: ${lastError}`,
  ].join('\n')
}
