import { Hono } from 'hono'
import { type AppEnv, requireAuth, requireMember } from '../middleware'

export const households = new Hono<AppEnv>()

households.use('/api/households/:hid/*', requireAuth, requireMember)
households.use('/api/households/:hid', requireAuth, requireMember)

households.get('/api/households/:hid', async (c) =>
  c.json(await c.env.DB.prepare('SELECT id, name FROM households WHERE id = ?').bind(c.req.param('hid')).first()))

households.get('/api/households/:hid/members', async (c) => {
  const { results } = await c.env.DB.prepare(
    'SELECT u.id, u.name FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.household_id = ? AND u.removed_at IS NULL ORDER BY u.name',
  ).bind(c.req.param('hid')).all()
  return c.json(results)
})
