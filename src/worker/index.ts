import { Hono } from 'hono'
import { serverNow } from '../server/clock'
import type { Env } from '../server/env'

const app = new Hono<{ Bindings: Env }>()

app.get('/api/health', (c) => c.json({ ok: true }))

app.get('/api/time', async (c) => c.json({ now: await serverNow(c.env.DB) }))

export default app
