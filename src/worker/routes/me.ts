import { Hono } from 'hono'
import { deleteCookie } from 'hono/cookie'
import { revokeSession } from '../../server/sessions'
import { type AppEnv, requireAuth, SESSION_COOKIE } from '../middleware'
import { whoAmI } from './join'

export const me = new Hono<AppEnv>()

me.get('/api/me', requireAuth, async (c) => c.json(await whoAmI(c.env.DB, c.var.userId)))

me.post('/api/logout', requireAuth, async (c) => {
  await revokeSession(c.env.DB, c.var.sessionId, c.var.now)
  deleteCookie(c, SESSION_COOKIE, { path: '/' })
  return c.json({ ok: true })
})
