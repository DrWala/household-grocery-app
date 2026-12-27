import { Hono } from 'hono'
import { type AppEnv, checkOrigin, withNow } from './middleware'
import { join } from './routes/join'
import { me } from './routes/me'

const app = new Hono<AppEnv>()

app.use('/api/*', withNow, checkOrigin)
app.get('/api/health', (c) => c.json({ ok: true }))
app.get('/api/time', (c) => c.json({ now: c.var.now }))
app.route('/', join)
app.route('/', me)

export default app
