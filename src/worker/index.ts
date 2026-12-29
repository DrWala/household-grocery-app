import { Hono } from 'hono'
import { logQuietly } from '../server/logs'
import { type AppEnv, checkOrigin, withNow } from './middleware'
import { households } from './routes/households'
import { join } from './routes/join'
import { logs } from './routes/logs'
import { me } from './routes/me'
import { sync } from './routes/sync'

const app = new Hono<AppEnv>()

app.use('/api/*', withNow, checkOrigin)
app.get('/api/health', (c) => c.json({ ok: true }))
app.get('/api/time', (c) => c.json({ now: c.var.now }))
app.route('/', join)
app.route('/', me)
app.route('/', households)
app.route('/', sync)
app.route('/', logs)

// Anything unexpected: record the route and the error's name only (never request contents), answer plainly.
app.onError(async (err, c) => {
  await logQuietly(c.env.DB, {
    userId: c.get('userId') ?? null, sessionId: c.get('sessionId') ?? null, build: null, now: c.get('now') ?? Date.now(),
    events: [{ level: 'error', event: 'server.error', details: { route: c.req.path, name: err.name }, at: c.get('now') ?? Date.now() }],
  })
  return c.json({ error: 'server_error' }, 500)
})

export default app
