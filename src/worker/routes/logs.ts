import { Hono } from 'hono'
import { MAX_EVENTS_PER_REQUEST, recordLogs } from '../../server/logs'
import { type AppEnv, requireAuth } from '../middleware'

export const logs = new Hono<AppEnv>()

logs.post('/api/logs', requireAuth, async (c) => {
  let body: { build?: unknown; events?: unknown }
  try { body = await c.req.json() } catch { return c.json({ error: 'bad_request' }, 400) }
  if (!Array.isArray(body.events) || typeof body.build !== 'number') return c.json({ error: 'bad_request' }, 400)
  if (body.events.length > MAX_EVENTS_PER_REQUEST) return c.json({ error: 'too_many_events', max: MAX_EVENTS_PER_REQUEST }, 413)
  return c.json(await recordLogs(c.env.DB, { userId: c.var.userId, sessionId: c.var.sessionId, build: body.build, events: body.events, now: c.var.now }))
})
