import { env } from 'cloudflare:test'
import { seedAccounts } from '../../src/server/seed'
import { call } from './helpers'

export const DAY = 24 * 60 * 60 * 1000
export const T0 = 1_800_000_000_000

/** Seeds the two sample households and adds one person with no memberships yet. */
export async function seedWithNewcomer() {
  await seedAccounts(env.DB)
  await env.DB.prepare('INSERT INTO users (id, name, created_at) VALUES (?, ?, ?)').bind('u-new', 'Newcomer', T0).run()
  return { db: env.DB, userId: 'u-new' }
}

export const memberOf = async (userId: string) =>
  (await env.DB.prepare('SELECT household_id FROM memberships WHERE user_id = ? ORDER BY household_id').bind(userId).all<{ household_id: string }>())
    .results.map((r) => r.household_id)

export const ORIGIN = 'http://localhost'

/** Posts JSON the way the app does, with a same-origin Origin header. */
export const postJson = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  call(path, { method: 'POST', headers: { 'content-type': 'application/json', origin: ORIGIN, ...headers }, body: JSON.stringify(body) })

export const cookieFrom = (res: Response) => (res.headers.get('set-cookie') ?? '').split(';')[0]
