import { env } from 'cloudflare:test'
import { describe, expect, it } from 'vitest'
import { cancelInvite, createInvite, redeemInvite } from '../../src/server/invites'
import { DAY, memberOf, seedWithNewcomer, T0 } from './fixtures'

const ip = 'ip-1'
const dev = { deviceLabel: 'Test phone', build: 3 }

describe('createInvite', () => {
  it('stores only a hash of the code and expires after 7 days', async () => {
    const { db, userId } = await seedWithNewcomer()
    const inv = await createInvite(db, { userId, householdIds: ['h-home'], now: T0 })
    expect(inv.expiresAt).toBe(T0 + 7 * DAY)
    const dump = JSON.stringify((await db.prepare('SELECT * FROM invites').all()).results)
    expect(dump).not.toContain(inv.code)
    expect(dump).not.toContain(inv.code.replaceAll('-', ''))
  })

  it('refuses a household that does not exist', async () => {
    const { db, userId } = await seedWithNewcomer()
    await expect(createInvite(db, { userId, householdIds: ['h-nope'], now: T0 })).rejects.toThrow(/household/i)
  })
})

describe('redeemInvite', () => {
  it('redeems once and adds the person to every listed household', async () => {
    const { db, userId } = await seedWithNewcomer()
    const { code } = await createInvite(db, { userId, householdIds: ['h-home', 'h-flat'], now: T0 })
    expect(await memberOf(userId)).toEqual([]) // memberships only take effect when the code is used
    const r = await redeemInvite(db, { code, ipKey: ip, now: T0 + 1000, ...dev })
    expect(r).toEqual({ ok: true, userId, householdIds: ['h-home', 'h-flat'], token: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/) })
    expect(await memberOf(userId)).toEqual(['h-flat', 'h-home'])
  })

  it('accepts a code typed in lower case with spaces', async () => {
    const { db, userId } = await seedWithNewcomer()
    const { code } = await createInvite(db, { userId, householdIds: ['h-home'], now: T0 })
    const typed = code.toLowerCase().replaceAll('-', ' ')
    expect((await redeemInvite(db, { code: typed, ipKey: ip, now: T0, ...dev })).ok).toBe(true)
  })

  it('says used the second time', async () => {
    const { db, userId } = await seedWithNewcomer()
    const { code } = await createInvite(db, { userId, householdIds: ['h-home'], now: T0 })
    await redeemInvite(db, { code, ipKey: ip, now: T0, ...dev })
    expect(await redeemInvite(db, { code, ipKey: ip, now: T0 + 5, ...dev })).toEqual({ ok: false, reason: 'used' })
  })

  it('works one millisecond before expiry and fails at expiry', async () => {
    const { db, userId } = await seedWithNewcomer()
    const a = await createInvite(db, { userId, householdIds: ['h-home'], now: T0 })
    const b = await createInvite(db, { userId, householdIds: ['h-home'], now: T0 })
    expect((await redeemInvite(db, { code: a.code, ipKey: ip, now: a.expiresAt - 1, ...dev })).ok).toBe(true)
    expect(await redeemInvite(db, { code: b.code, ipKey: ip, now: b.expiresAt, ...dev })).toEqual({ ok: false, reason: 'expired' })
  })

  it('says expired after 8 days', async () => {
    const { db, userId } = await seedWithNewcomer()
    const { code } = await createInvite(db, { userId, householdIds: ['h-home'], now: T0 })
    expect(await redeemInvite(db, { code, ipKey: ip, now: T0 + 8 * DAY, ...dev })).toEqual({ ok: false, reason: 'expired' })
  })

  it('says cancelled for a cancelled code', async () => {
    const { db, userId } = await seedWithNewcomer()
    const { id, code } = await createInvite(db, { userId, householdIds: ['h-home'], now: T0 })
    await cancelInvite(db, id, T0 + 1)
    expect(await redeemInvite(db, { code, ipKey: ip, now: T0 + 2, ...dev })).toEqual({ ok: false, reason: 'cancelled' })
    expect(await memberOf(userId)).toEqual([])
  })

  it('says invalid for unknown or malformed codes', async () => {
    const { db } = await seedWithNewcomer()
    expect(await redeemInvite(db, { code: 'ABCD-EFGH-JKM', ipKey: ip, now: T0, ...dev })).toEqual({ ok: false, reason: 'invalid' })
    expect(await redeemInvite(db, { code: 'nonsense', ipKey: ip, now: T0, ...dev })).toEqual({ ok: false, reason: 'invalid' })
  })

  it('refuses a code for a person who has been removed', async () => {
    const { db, userId } = await seedWithNewcomer()
    const { code } = await createInvite(db, { userId, householdIds: ['h-home'], now: T0 })
    await db.prepare('UPDATE users SET removed_at = ? WHERE id = ?').bind(T0, userId).run()
    expect((await redeemInvite(db, { code, ipKey: ip, now: T0 + 1, ...dev })).ok).toBe(false)
  })

  it('lets exactly one of ten simultaneous attempts win', async () => {
    const { db, userId } = await seedWithNewcomer()
    const { code } = await createInvite(db, { userId, householdIds: ['h-home'], now: T0 })
    const results = await Promise.all(Array.from({ length: 10 }, (_, i) => redeemInvite(db, { code, ipKey: `ip-${i}`, now: T0 + 1, ...dev })))
    expect(results.filter((r) => r.ok)).toHaveLength(1)
    expect(results.filter((r) => !r.ok && r.reason === 'used')).toHaveLength(9)
  })

  it('works for a person who already belongs to a household (new phone)', async () => {
    const { db } = await seedWithNewcomer()
    const { code } = await createInvite(db, { userId: 'u-sam', householdIds: ['h-home', 'h-flat'], now: T0 })
    expect((await redeemInvite(db, { code, ipKey: ip, now: T0, ...dev })).ok).toBe(true)
    expect(await memberOf('u-sam')).toEqual(['h-flat', 'h-home'])
  })
})

describe('atomic redemption', () => {
  it('uses the code, adds memberships and creates the session together, or none of them', async () => {
    const { db, userId } = await seedWithNewcomer()
    const { code } = await createInvite(db, { userId, householdIds: ['h-home'], now: T0 })
    await db.prepare("CREATE TRIGGER fail_session BEFORE INSERT ON sessions BEGIN SELECT RAISE(ABORT, 'boom'); END").run()
    await expect(redeemInvite(db, { code, ipKey: ip, now: T0 + 1, ...dev })).rejects.toThrow()
    expect(await memberOf(userId)).toEqual([])
    expect((await db.prepare('SELECT used_at FROM invites').first<{ used_at: number | null }>())!.used_at).toBeNull()
    await db.prepare('DROP TRIGGER fail_session').run()
    expect((await redeemInvite(db, { code, ipKey: ip, now: T0 + 2, ...dev })).ok).toBe(true)
    expect(await memberOf(userId)).toEqual(['h-home'])
  })

  it('records the device and build on the new session', async () => {
    const { db, userId } = await seedWithNewcomer()
    const { code } = await createInvite(db, { userId, householdIds: ['h-home'], now: T0 })
    await redeemInvite(db, { code, ipKey: ip, now: T0 + 1, ...dev })
    expect(await db.prepare('SELECT device_label, build_number FROM sessions').first()).toEqual({ device_label: 'Test phone', build_number: 3 })
  })
})

describe('rate limiting', () => {
  const wrong = (n: number, key = ip, at = T0) =>
    Promise.all(Array.from({ length: n }, () => redeemInvite(env.DB, { code: 'ABCD-EFGH-JKM', ipKey: key, now: at, ...dev })))

  it('blocks the sixth attempt after five failures, even with the right code', async () => {
    const { db, userId } = await seedWithNewcomer()
    const { code } = await createInvite(db, { userId, householdIds: ['h-home'], now: T0 })
    for (const r of await wrong(5)) expect(r).toEqual({ ok: false, reason: 'invalid' })
    expect(await redeemInvite(db, { code, ipKey: ip, now: T0 + 1, ...dev })).toEqual({ ok: false, reason: 'rate_limited' })
  })

  it('holds even when attempts arrive at the same moment', async () => {
    await seedWithNewcomer()
    const results = await wrong(20)
    expect(results.filter((r) => !r.ok && r.reason === 'invalid')).toHaveLength(5)
    expect(results.filter((r) => !r.ok && r.reason === 'rate_limited')).toHaveLength(15)
  })

  it('does not affect other addresses and clears after the window', async () => {
    const { db, userId } = await seedWithNewcomer()
    const { code } = await createInvite(db, { userId, householdIds: ['h-home'], now: T0 })
    await wrong(5)
    expect((await redeemInvite(db, { code, ipKey: 'other', now: T0 + 1, ...dev })).ok).toBe(true)
    expect(await redeemInvite(db, { code: 'ABCD-EFGH-JKM', ipKey: ip, now: T0 + 16 * 60 * 1000, ...dev })).toEqual({ ok: false, reason: 'invalid' })
  })
})
