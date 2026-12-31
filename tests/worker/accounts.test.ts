import { env } from 'cloudflare:test'
import { describe, expect, it } from 'vitest'
import {
  addToHousehold, createHousehold, deleteHousehold, createPerson, issueNewPhoneCode, listDevices, removeFromHousehold,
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

describe('deleteHousehold', () => {
  const ops = (h: string) => [
    { id: `${h}-p`, v: 1 as const, table: 'places' as const, rowId: `${h}-place`, kind: 'upsert' as const, fields: { name: 'NTUC' }, ts: T0 },
    { id: `${h}-i`, v: 1 as const, table: 'items' as const, rowId: `${h}-item`, kind: 'upsert' as const, fields: { name: 'Milk' }, ts: T0 },
    { id: `${h}-e`, v: 1 as const, table: 'entries' as const, rowId: `${h}-entry`, kind: 'upsert' as const, fields: { item_id: `${h}-item`, place_id: `${h}-place`, shop_id: '', quantity: '', status: 'in_basket', added_by: 'u-sam' }, ts: T0 },
    { id: `${h}-t`, v: 1 as const, table: 'ticks' as const, rowId: `${h}-tick`, kind: 'upsert' as const, fields: { entry_id: `${h}-entry`, user_id: 'u-sam', ticked_at: T0, unticked_at: null, bought_note: '' }, ts: T0 },
  ]
  const count = async (table: string, h: string) => (await db().prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE household_id = ?`).bind(h).first<{ n: number }>())!.n

  it('removes the household and everything in it, and leaves other households alone', async () => {
    const { applyOps } = await import('../../src/server/sync/apply')
    const a = await createHousehold(db(), 'Beach house', T0); const b = await createHousehold(db(), 'Cabin', T0)
    const sam = await createPerson(db(), { name: 'Sam', householdIds: [b.id], now: T0 }) // keeps u-sam out of it: a real user for the tick
    for (const h of [a.id, b.id]) await applyOps(db(), { householdId: h, userId: sam.userId, ops: ops(h).map((o) => (o.table === 'ticks' ? { ...o, fields: { ...o.fields, user_id: sam.userId } } : o)), now: T0 })
    expect(await count('entries', a.id)).toBe(1)
    await deleteHousehold(db(), a.id, T0)
    for (const t of ['places', 'items', 'entries', 'ticks', 'applied_operations']) expect(await count(t, a.id)).toBe(0)
    expect(await db().prepare('SELECT 1 FROM households WHERE id = ?').bind(a.id).first()).toBeNull()
    for (const t of ['places', 'items', 'entries', 'ticks']) expect(await count(t, b.id)).toBe(1)
  })
  it('refuses while someone belongs to it', async () => {
    const h = await createHousehold(db(), 'Beach house', T0)
    const p = await createPerson(db(), { name: 'Sam', householdIds: [h.id], now: T0 })
    await addToHousehold(db(), p.userId, h.id, T0)
    await expect(deleteHousehold(db(), h.id, T0)).rejects.toThrow(/people/i)
    expect(await db().prepare('SELECT 1 FROM households WHERE id = ?').bind(h.id).first()).not.toBeNull()
  })
  it('cancels an unused invite that named only it, and only drops it from an invite that named others too', async () => {
    const h = await createHousehold(db(), 'Beach house', T0); const other = await createHousehold(db(), 'Cabin', T0)
    const solo = await createPerson(db(), { name: 'Kim', householdIds: [h.id], now: T0 })
    const both = await createPerson(db(), { name: 'Lee', householdIds: [h.id, other.id], now: T0 })
    await deleteHousehold(db(), h.id, T0)
    const row = (id: string) => db().prepare('SELECT cancelled_at, household_ids FROM invites WHERE id = ?').bind(id).first<{ cancelled_at: number | null; household_ids: string }>()
    expect((await row(solo.invite.id))!.cancelled_at).toBe(T0)
    const kept = (await row(both.invite.id))!
    expect(kept.cancelled_at).toBeNull()
    expect(JSON.parse(kept.household_ids)).toEqual([other.id])
  })
})

