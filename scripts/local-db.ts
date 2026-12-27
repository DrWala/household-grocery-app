import { getPlatformProxy } from 'wrangler'
import type { Env } from '../src/server/env.ts'

/** Where local database files live. Tests set LOCAL_STATE_DIR so they never touch your development data. */
export const stateDir = () => process.env.LOCAL_STATE_DIR ?? '.wrangler/state'

/** Opens the local D1 database that `npm run dev` also uses. Never touches production. */
export async function openLocalDb() {
  // Wrangler keeps its files under a v3 folder.
  const proxy = await getPlatformProxy<Env>({ configPath: 'wrangler.jsonc', persist: { path: `${stateDir()}/v3` } })
  return { db: proxy.env.DB, dispose: () => proxy.dispose() }
}
