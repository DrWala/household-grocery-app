import { env } from 'cloudflare:test'
import { describe, expect, it } from 'vitest'
import {
  addToHousehold, createHousehold, createPerson, issueNewPhoneCode, listDevices, removeFromHousehold,
  removePerson, renameHousehold, signOutEverywhere,
} from '../../src/server/accounts'
import { redeemInvite } from '../../src/server/invites'
import { createSession } from '../../src/server/sessions'
import { seedAccounts } from '../../src/server/seed'
import { call } from './helpers'
import { memberOf, T0 } from './fixtures'

const db = () => env.DB
const login = async (userId: string, build = 1) =>
  `session=${await createSession(db(), { userId, deviceLabel: `${userId} phone`, build, now: T0 })}`
const me = (cookie: string) => call('/api/me', { headers: { cookie } })

describe('households', () => {
  it('creates and renames', async () => {
    const a = await createHousehold(db(), 'Beach house', T0)
    const b = await createHousehold(db(), 'Cabin', T0)
    await renameHousehold(db(), a.id, 'Beach house 2')
    const rows = (await db().prepare('SELECT id, name, sync_version FROM households ORDER BY name').all<{ id: string; name: string; sync_version: string }>()).results
    expect(rows.map((r) => r.name)).toEqual(['Beach house 2', 'Cabin'])
    expect(rows[0].sync_version).not.toBe(rows[1].sync_version)
    expect(b.id).not.toBe(a.id)
  })
})

describe('createPerson', () => {
  it('creates the person and an invite; memberships wait for the code', async () => {
    await seedAccounts(db())
    const { userId, invite } = await createPerson(db(), { name: 'Robin', householdIds: ['h-home', 'h-flat'], now: T0 })
    expect(await memberOf(userId)).toEqual([])
    expect((await db().prepare('SELECT name FROM users WHERE id = ?').bind(userId).first<{ name: string }>())!.name).toBe('Robin')
    const r = await redeemInvite(db(), { code: invite.code, ipKey: 'k', now: T0 + 1, deviceLabel: 'x', build: 1 })
    expect(r.ok).toBe(true)
    expect(await memberOf(userId)).toEqual(['h-flat', 'h-home'])
  })

  it('leaves no person behind when a household is unknown', async () => {
    await seedAccounts(db())
    await expect(createPerson(db(), { name: 'Ghost', householdIds: ['h-nope'], now: T0 })).rejects.toThrow()
    expect((await db().prepare("SELECT COUNT(*) AS n FROM users WHERE name = 'Ghost'").first<{ n: number }>())!.n).toBe(0)
  })
})

describe('memberships', () => {
  it('adds an existing person to another household without a code, twice safely', async () => {
    await seedAccounts(db())
    await addToHousehold(db(), 'u-dad', 'h-flat', T0)
    await addToHousehold(db(), 'u-dad', 'h-flat', T0)
    expect(await memberOf('u-dad')).toEqual(['h-flat', 'h-home'])
  })

  it('removing one of two households keeps the person signed in', async () => {
    await seedAccounts(db())
    const cookie = await login('u-sam')
    await removeFromHousehold(db(), 'u-sam', 'h-flat', T0)
    expect(await memberOf('u-sam')).toEqual(['h-home'])
    expect((await me(cookie)).status).toBe(200)
    expect((await call('/api/households/h-flat', { headers: { cookie } })).status).toBe(403)
  })

  it('removing the last household signs the person out everywhere', async () => {
    await seedAccounts(db())
    const cookie = await login('u-alex')
    await removeFromHousehold(db(), 'u-alex', 'h-flat', T0)
    expect((await me(cookie)).status).toBe(401)
  })
})

describe('codes that are still unused when someone is removed from a household', () => {
  it('cannot put them back into that household', async () => {
    await seedAccounts(db())
    const { code } = await issueNewPhoneCode(db(), 'u-sam', T0) // carries h-home and h-flat
    await removeFromHousehold(db(), 'u-sam', 'h-flat', T0 + 1)
    const r = await redeemInvite(db(), { code, ipKey: 'k', now: T0 + 2, deviceLabel: 'x', build: 1 })
    expect(r).toEqual({ ok: false, reason: 'cancelled' })
    expect(await memberOf('u-sam')).toEqual(['h-home'])
  })

  it('leaves codes for other households alone', async () => {
    await seedAccounts(db())
    const { invite } = await createPerson(db(), { name: 'Robin', householdIds: ['h-home'], now: T0 })
    await removeFromHousehold(db(), 'u-sam', 'h-flat', T0 + 1)
    expect((await redeemInvite(db(), { code: invite.code, ipKey: 'k', now: T0 + 2, deviceLabel: 'x', build: 1 })).ok).toBe(true)
  })
})

describe('a lost first code', () => {
  it('gets a fresh code for the same households and cancels the old one', async () => {
    await seedAccounts(db())
    const { userId, invite } = await createPerson(db(), { name: 'Robin', householdIds: ['h-home', 'h-flat'], now: T0 })
    const fresh = await issueNewPhoneCode(db(), userId, T0 + 1)
    expect(await redeemInvite(db(), { code: invite.code, ipKey: 'k', now: T0 + 2, deviceLabel: 'x', build: 1 })).toEqual({ ok: false, reason: 'cancelled' })
    const r = await redeemInvite(db(), { code: fresh.code, ipKey: 'k', now: T0 + 3, deviceLabel: 'x', build: 1 })
    expect(r.ok).toBe(true)
    expect(await memberOf(userId)).toEqual(['h-flat', 'h-home'])
  })

  it('leaves only one live code per person when several are issued', async () => {
    await seedAccounts(db())
    const a = await issueNewPhoneCode(db(), 'u-sam', T0)
    const b = await issueNewPhoneCode(db(), 'u-sam', T0 + 1)
    expect((await redeemInvite(db(), { code: a.code, ipKey: 'k', now: T0 + 2, deviceLabel: 'x', build: 1 })).ok).toBe(false)
    expect((await redeemInvite(db(), { code: b.code, ipKey: 'k', now: T0 + 2, deviceLabel: 'x', build: 1 })).ok).toBe(true)
  })

  it('says why when a person has no household and no pending code', async () => {
    await seedAccounts(db())
    await env.DB.prepare('INSERT INTO users (id, name, created_at) VALUES (?, ?, ?)').bind('u-empty', 'Empty', T0).run()
    await expect(issueNewPhoneCode(db(), 'u-empty', T0)).rejects.toThrow(/no household/i)
  })
})

describe('removePerson', () => {
  it('signs out, clears memberships and kills unused codes', async () => {
    await seedAccounts(db())
    const cookie = await login('u-mum')
    const code = (await issueNewPhoneCode(db(), 'u-mum', T0)).code
    await removePerson(db(), 'u-mum', T0 + 1)
    expect((await me(cookie)).status).toBe(401)
    expect(await memberOf('u-mum')).toEqual([])
    expect((await redeemInvite(db(), { code, ipKey: 'k', now: T0 + 2, deviceLabel: 'x', build: 1 })).ok).toBe(false)
  })
})

describe('issueNewPhoneCode', () => {
  it('lets an existing person log in on a second phone, keeping the first', async () => {
    await seedAccounts(db())
    const first = await login('u-sam')
    const { code } = await issueNewPhoneCode(db(), 'u-sam', T0)
    const res = await call('/api/join', {
      method: 'POST', headers: { origin: 'http://localhost', 'content-type': 'application/json' },
      body: JSON.stringify({ code, deviceLabel: 'New phone' }),
    })
    expect(res.status).toBe(200)
    const second = (res.headers.get('set-cookie') ?? '').split(';')[0]
    expect((await me(first)).status).toBe(200)
    expect((await me(second)).status).toBe(200)
    expect(await memberOf('u-sam')).toEqual(['h-flat', 'h-home'])
  })

  it('refuses a removed person and a person with no household', async () => {
    await seedAccounts(db())
    await removePerson(db(), 'u-mum', T0)
    await expect(issueNewPhoneCode(db(), 'u-mum', T0)).rejects.toThrow()
  })
})

describe('signOutEverywhere and listDevices', () => {
  it('revokes every session of one person and nobody else', async () => {
    await seedAccounts(db())
    const a1 = await login('u-sam')
    const a2 = await login('u-sam')
    const d = await login('u-dad')
    await signOutEverywhere(db(), 'u-sam', T0 + 1)
    expect((await me(a1)).status).toBe(401)
    expect((await me(a2)).status).toBe(401)
    expect((await me(d)).status).toBe(200)
  })

  it('lists active devices with person, label, build and last seen', async () => {
    await seedAccounts(db())
    await login('u-dad', 12)
    await login('u-sam', 9)
    await signOutEverywhere(db(), 'u-sam', T0 + 1)
    const list = await listDevices(db())
    expect(list).toEqual([expect.objectContaining({ person: 'Dad', deviceLabel: 'u-dad phone', build: 12, lastSeenAt: T0 })])
  })
})
