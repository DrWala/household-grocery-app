import { env } from 'cloudflare:test'
import { describe, expect, it } from 'vitest'
import { setClockOffset } from '../../src/server/clock'
import { createInvite } from '../../src/server/invites'
import { authenticate, createSession, revokeSessions } from '../../src/server/sessions'
import { buildCookieOptions } from '../../src/worker/middleware'
import { call } from './helpers'
import { cookieFrom, DAY, ORIGIN, postJson, seedWithNewcomer } from './fixtures'

/** Creates an invite for the newcomer and joins with it; returns the session cookie. */
async function joinNewcomer(households = ['h-home']) {
  const { db, userId } = await seedWithNewcomer()
  const { code } = await createInvite(db, { userId, householdIds: households, now: Date.now() })
  const res = await postJson('/api/join', { code, deviceLabel: 'Test phone' }, { 'x-build': '7' })
  return { res, cookie: cookieFrom(res), userId, code }
}

describe('POST /api/join', () => {
  it('sets a session cookie with production flags and returns the households', async () => {
    const { res } = await joinNewcomer(['h-home', 'h-flat'])
    expect(res.status).toBe(200)
    const sc = res.headers.get('set-cookie')!
    expect(sc).toMatch(/^session=[A-Za-z0-9_-]{43};/)
    for (const flag of ['Secure', 'HttpOnly', 'SameSite=Lax', 'Max-Age=31536000', 'Path=/']) expect(sc).toContain(flag)
    const body = (await res.json()) as { user: { name: string }; households: Array<{ id: string }> }
    expect(body.user.name).toBe('Newcomer')
    expect(body.households.map((h) => h.id).sort()).toEqual(['h-flat', 'h-home'])
  })

  it('records the device label and build number', async () => {
    await joinNewcomer()
    const s = await env.DB.prepare('SELECT device_label, build_number FROM sessions').first()
    expect(s).toEqual({ device_label: 'Test phone', build_number: 7 })
  })

  it('stores only a hash of the token', async () => {
    const { cookie } = await joinNewcomer()
    const token = cookie.split('=')[1]
    const dump = JSON.stringify((await env.DB.prepare('SELECT * FROM sessions').all()).results)
    expect(dump).not.toContain(token)
  })

  it.each([
    ['used', 400],
    ['invalid', 400],
  ])('answers %s with %i', async (reason, status) => {
    const { code } = await joinNewcomer()
    const res = await postJson('/api/join', { code: reason === 'used' ? code : 'ABCD-EFGH-JKM', deviceLabel: 'x' })
    expect(res.status).toBe(status)
    expect(await res.json()).toEqual({ error: reason })
  })

  it('answers 429 after five wrong codes from one address', async () => {
    for (let i = 0; i < 5; i++) await postJson('/api/join', { code: 'ABCD-EFGH-JKM', deviceLabel: 'x' })
    const res = await postJson('/api/join', { code: 'ABCD-EFGH-JKM', deviceLabel: 'x' })
    expect(res.status).toBe(429)
    expect(await res.json()).toEqual({ error: 'rate_limited' })
  })

  it('rejects a body that is not JSON', async () => {
    const res = await call('/api/join', { method: 'POST', headers: { origin: ORIGIN }, body: 'nope' })
    expect(res.status).toBe(400)
  })

  it('accepts a code that expired only after the test clock moves forward', async () => {
    const { db, userId } = await seedWithNewcomer()
    const { code } = await createInvite(db, { userId, householdIds: ['h-home'], now: Date.now() })
    await setClockOffset(db, 8 * DAY)
    const res = await postJson('/api/join', { code, deviceLabel: 'x' })
    expect(await res.json()).toEqual({ error: 'expired' })
  })
})

describe('origin check', () => {
  it('refuses a write from another origin or with no origin', async () => {
    const other = await postJson('/api/join', { code: 'x', deviceLabel: 'x' }, { origin: 'https://evil.example' })
    expect(other.status).toBe(403)
    const none = await call('/api/join', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })
    expect(none.status).toBe(403)
  })

  it('does not require an origin on reads', async () => {
    expect((await call('/api/health')).status).toBe(200)
  })
})

describe('GET /api/me', () => {
  it('is 401 without a cookie', async () => {
    expect((await call('/api/me')).status).toBe(401)
  })

  it('returns the person and their households when logged in', async () => {
    const { cookie } = await joinNewcomer(['h-flat'])
    const res = await call('/api/me', { headers: { cookie } })
    expect(res.status).toBe(200)
    const body = (await res.json()) as { user: { name: string }; households: Array<{ name: string }> }
    expect(body.user.name).toBe('Newcomer')
    expect(body.households.map((h) => h.name)).toEqual(['Weekend flat'])
  })

  it('is 401 for a tampered token', async () => {
    const { cookie } = await joinNewcomer()
    const last = cookie.endsWith('A') ? 'B' : 'A' // always a different token
    expect((await call('/api/me', { headers: { cookie: cookie.slice(0, -1) + last } })).status).toBe(401)
  })

  it('is 401 once the session is revoked', async () => {
    const { cookie, userId } = await joinNewcomer()
    await revokeSessions(env.DB, userId, Date.now())
    expect((await call('/api/me', { headers: { cookie } })).status).toBe(401)
  })

  it('is 401 after a year without use', async () => {
    const { cookie } = await joinNewcomer()
    await setClockOffset(env.DB, 400 * DAY)
    expect((await call('/api/me', { headers: { cookie } })).status).toBe(401)
  })

  it('is 401 for a removed person', async () => {
    const { cookie, userId } = await joinNewcomer()
    await env.DB.prepare('UPDATE users SET removed_at = ? WHERE id = ?').bind(Date.now(), userId).run()
    expect((await call('/api/me', { headers: { cookie } })).status).toBe(401)
  })
})

describe('POST /api/logout', () => {
  it('revokes this session only', async () => {
    const { cookie, userId } = await joinNewcomer()
    const other = await createSession(env.DB, { userId, deviceLabel: 'Other', build: 1, now: Date.now() })
    const res = await call('/api/logout', { method: 'POST', headers: { cookie, origin: ORIGIN } })
    expect(res.status).toBe(200)
    expect((await call('/api/me', { headers: { cookie } })).status).toBe(401)
    expect((await call('/api/me', { headers: { cookie: `session=${other}` } })).status).toBe(200)
  })
})

describe('session renewal reaches the cookie', () => {
  it('re-sends the cookie with a fresh one-year lifetime once an hour has passed, and not before', async () => {
    const { cookie } = await joinNewcomer()
    const soon = await call('/api/me', { headers: { cookie } })
    expect(soon.headers.get('set-cookie')).toBeNull()
    await setClockOffset(env.DB, 2 * 60 * 60 * 1000)
    const later = await call('/api/me', { headers: { cookie } })
    const sc = later.headers.get('set-cookie')!
    expect(sc).toContain(cookie) // same token
    for (const flag of ['Max-Age=31536000', 'Secure', 'HttpOnly', 'SameSite=Lax']) expect(sc).toContain(flag)
  })
})

describe('sessions', () => {
  it('renews at most once an hour', async () => {
    const { db, userId } = await seedWithNewcomer()
    const t = 1_800_000_000_000
    const token = await createSession(db, { userId, deviceLabel: 'x', build: 1, now: t })
    const row = () => db.prepare('SELECT last_seen_at, expires_at FROM sessions').first<{ last_seen_at: number; expires_at: number }>()
    expect((await row())!.expires_at).toBe(t + 365 * DAY)
    await authenticate(db, token, t + 10 * 60 * 1000)
    expect((await row())!.last_seen_at).toBe(t)
    await authenticate(db, token, t + 2 * 60 * 60 * 1000)
    expect(await row()).toEqual({ last_seen_at: t + 2 * 60 * 60 * 1000, expires_at: t + 2 * 60 * 60 * 1000 + 365 * DAY })
  })
})

describe('cookie options', () => {
  const e = (v?: string) => ({ DEV_INSECURE_COOKIES: v }) as never
  it('is Secure unless a development build is told otherwise', () => {
    expect(buildCookieOptions(e(), true).secure).toBe(true)
    expect(buildCookieOptions(e('1'), true).secure).toBe(false)
  })
  it('ignores the switch in a production build', () => {
    expect(buildCookieOptions(e('1'), false).secure).toBe(true)
  })
})
