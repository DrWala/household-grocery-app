import { Hono } from 'hono'
import type { Env } from '../server/env'

const app = new Hono<{ Bindings: Env }>()

app.get('/api/health', (c) => c.json({ ok: true }))

export default app
