import { getCookie, setCookie } from 'hono/cookie'
import type { CookieOptions } from 'hono/utils/cookie'
import { createMiddleware } from 'hono/factory'
import { serverNow } from '../server/clock'
import type { Env } from '../server/env'
import { authenticate } from '../server/sessions'

export type AppEnv = {
  Bindings: Env
  Variables: { userId: string; sessionId: string; now: number }
}

export const SESSION_COOKIE = 'session'

/** Cookie settings. Secure is dropped only in a development build when the switch is set. */
export function buildCookieOptions(env: Pick<Env, 'DEV_INSECURE_COOKIES'>, devTools: boolean = __DEV_TOOLS__): CookieOptions {
  const insecure = devTools && env.DEV_INSECURE_COOKIES === '1'
  return { httpOnly: true, secure: !insecure, sameSite: 'Lax', path: '/', maxAge: 365 * 24 * 60 * 60 }
}

/** Puts the server time on the request so every handler agrees on "now". */
export const withNow = createMiddleware<AppEnv>(async (c, next) => {
  c.set('now', await serverNow(c.env.DB))
  await next()
})

/** Writes must come from the app's own origin. */
export const checkOrigin = createMiddleware<AppEnv>(async (c, next) => {
  if (!['GET', 'HEAD', 'OPTIONS'].includes(c.req.method) && c.req.header('origin') !== new URL(c.req.url).origin) {
    return c.json({ error: 'bad_origin' }, 403)
  }
  await next()
})

export const requireAuth = createMiddleware<AppEnv>(async (c, next) => {
  const token = getCookie(c, SESSION_COOKIE)
  const who = token ? await authenticate(c.env.DB, token, c.var.now) : null
  if (!who) return c.json({ error: 'unauthenticated' }, 401)
  c.set('userId', who.userId)
  c.set('sessionId', who.sessionId)
  // The database lifetime was just extended; extend the browser's copy of the cookie to match.
  if (who.renewed && token) setCookie(c, SESSION_COOKIE, token, buildCookieOptions(c.env))
  await next()
})

/**
 * Every household route uses this. Unknown and forbidden households answer identically,
 * so nobody can probe which households exist.
 */
export const requireMember = createMiddleware<AppEnv>(async (c, next) => {
  const hid = c.req.param('hid') ?? ''
  const row = await c.env.DB.prepare('SELECT 1 AS ok FROM memberships WHERE household_id = ? AND user_id = ?')
    .bind(hid, c.var.userId).first()
  if (!row) return c.json({ error: 'forbidden' }, 403)
  await next()
})
