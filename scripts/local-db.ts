import { getPlatformProxy } from 'wrangler'
import type { Env } from '../src/server/env.ts'

/** Opens the local D1 database that `npm run dev` also uses. Never touches production. */
export async function openLocalDb() {
  const proxy = await getPlatformProxy<Env>({ configPath: 'wrangler.jsonc' })
  return { db: proxy.env.DB, dispose: () => proxy.dispose() }
}
