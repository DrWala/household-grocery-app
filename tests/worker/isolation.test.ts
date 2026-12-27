import { env } from 'cloudflare:test'
import { beforeEach, describe, expect, it } from 'vitest'
import { createSession } from '../../src/server/sessions'
import { seedAccounts } from '../../src/server/seed'
import { call } from './helpers'

// Seed: Sam is in both households, Dad and Mum only in "Our home", Alex only in "Weekend flat".
const as: Record<string, string> = {}
beforeEach(async () => {
  await seedAccounts(env.DB)
  for (const u of ['u-sam', 'u-dad', 'u-alex']) {
    as[u] = `session=${await createSession(env.DB, { userId: u, deviceLabel: 'test', build: 1, now: Date.now() })}`
  }
})
const get = (path: string, who: string) => call(path, { headers: { cookie: as[who] } })

describe('household isolation', () => {
  it('lets a member read their own household', async () => {
    const res = await get('/api/households/h-home', 'u-dad')
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ id: 'h-home', name: 'Our home' })
  })

  it('lets a person in two households read both', async () => {
    expect((await get('/api/households/h-home', 'u-sam')).status).toBe(200)
    expect((await get('/api/households/h-flat', 'u-sam')).status).toBe(200)
  })

  it('refuses a member of another household', async () => {
    const res = await get('/api/households/h-flat', 'u-dad')
    expect(res.status).toBe(403)
    expect(await res.json()).toEqual({ error: 'forbidden' })
  })

  it('answers an unknown household exactly like a forbidden one', async () => {
    const unknown = await get('/api/households/h-nope', 'u-dad')
    const forbidden = await get('/api/households/h-flat', 'u-dad')
    expect(unknown.status).toBe(403)
    expect(await unknown.json()).toEqual(await forbidden.json())
  })

  it('does not treat a crafted id as a wildcard', async () => {
    expect((await get(`/api/households/${encodeURIComponent("h-flat' OR '1'='1")}`, 'u-dad')).status).toBe(403)
  })

  it('lists only the members of the household asked about', async () => {
    const res = await get('/api/households/h-home/members', 'u-sam')
    const names = ((await res.json()) as Array<{ name: string }>).map((m) => m.name).sort()
    expect(names).toEqual(['Dad', 'Mum', 'Sam'])
    expect((await get('/api/households/h-home/members', 'u-alex')).status).toBe(403)
  })

  it('needs a login', async () => {
    expect((await call('/api/households/h-home')).status).toBe(401)
  })

  it('stops a person at their next request once they are removed from the household', async () => {
    expect((await get('/api/households/h-home', 'u-dad')).status).toBe(200)
    await env.DB.prepare("DELETE FROM memberships WHERE user_id = 'u-dad' AND household_id = 'h-home'").run()
    expect((await get('/api/households/h-home', 'u-dad')).status).toBe(403)
  })
})
