import { Hono } from 'hono'
import { setCookie } from 'hono/cookie'
import { sha256Hex } from '../../server/crypto'
import { redeemInvite } from '../../server/invites'
import { createSession } from '../../server/sessions'
import { type AppEnv, buildCookieOptions, SESSION_COOKIE } from '../middleware'

export const join = new Hono<AppEnv>()

join.post('/api/join', async (c) => {
  const body = await c.req.json<{ code?: unknown; deviceLabel?: unknown }>().catch(() => null)
  if (!body || typeof body.code !== 'string') return c.json({ error: 'invalid' }, 400)
  const ip = c.req.header('cf-connecting-ip') ?? 'local'
  const r = await redeemInvite(c.env.DB, { code: body.code, ipKey: await sha256Hex(`ip:${ip}`), now: c.var.now })
  if (!r.ok) return c.json({ error: r.reason }, r.reason === 'rate_limited' ? 429 : 400)

  const label = typeof body.deviceLabel === 'string' ? body.deviceLabel.slice(0, 80) : 'Unknown device'
  const build = Number.parseInt(c.req.header('x-build') ?? '0', 10) || 0
  const token = await createSession(c.env.DB, { userId: r.userId, deviceLabel: label, build, now: c.var.now })
  setCookie(c, SESSION_COOKIE, token, buildCookieOptions(c.env))
  return c.json(await whoAmI(c.env.DB, r.userId))
})

export async function whoAmI(db: D1Database, userId: string) {
  const user = await db.prepare('SELECT id, name FROM users WHERE id = ?').bind(userId).first<{ id: string; name: string }>()
  const { results } = await db.prepare(
    'SELECT h.id, h.name FROM memberships m JOIN households h ON h.id = m.household_id WHERE m.user_id = ? ORDER BY h.name',
  ).bind(userId).all<{ id: string; name: string }>()
  return { user, households: results }
}
