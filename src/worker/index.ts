import { Hono } from 'hono'
import { type AppEnv, checkOrigin, withNow } from './middleware'
import { households } from './routes/households'
import { join } from './routes/join'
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

export default app
