import { env } from 'cloudflare:test'
import { describe, expect, it } from 'vitest'
import { applyOps } from '../../src/server/sync/apply'
import { seedAccounts } from '../../src/server/seed'
import { sourceId } from '../../src/shared/sync/schema'
import type { Op } from '../../src/shared/sync/types'
import { T0 } from './fixtures'

let n = 0
const op = (table: Op['table'], rowId: string, fields: Op['fields'], ts = T0, over: Partial<Op> = {}): Op =>
  ({ id: `op-${++n}`, v: 1, table, rowId, kind: 'upsert', fields, ts, ...over })

const args = (ops: unknown[], over: { householdId?: string; userId?: string; now?: number } = {}) =>
  ({ householdId: 'h-home', userId: 'u-sam', ops, now: T0 + 1000, ...over })
const rev = async (h = 'h-home') => (await env.DB.prepare('SELECT rev FROM households WHERE id = ?').bind(h).first<{ rev: number }>())!.rev
const row = (table: string, id: string) => env.DB.prepare(`SELECT * FROM ${table} WHERE id = ?`).bind(id).first<Record<string, unknown>>()

describe('applyOps', () => {
  it('creates rows, raises rev once for the whole batch and stamps every row with it', async () => {
    await seedAccounts(env.DB)
    const res = await applyOps(env.DB, args([op('places', 'p1', { name: 'NTUC' }), op('shops', 's1', { place_id: 'p1', name: 'Bakery' })]))
    expect(res.applied).toHaveLength(2)
    expect(res.rejected).toEqual([])
    expect(await rev()).toBe(1)
    expect(await row('places', 'p1')).toMatchObject({ name: 'NTUC', rev: 1, household_id: 'h-home', updated_by: 'u-sam' })
    expect(await row('shops', 's1')).toMatchObject({ place_id: 'p1', rev: 1 })
  })

  it('leaves one correct row and does not move rev when the same operation arrives twice', async () => {
    await seedAccounts(env.DB)
    const o = op('places', 'p1', { name: 'NTUC' })
    await applyOps(env.DB, args([o]))
    const second = await applyOps(env.DB, args([o]))
    expect(second.applied).toEqual([o.id])
    expect(await rev()).toBe(1)
    expect((await env.DB.prepare('SELECT COUNT(*) AS c FROM places').first<{ c: number }>())!.c).toBe(1)
  })

  it('does not let an old edit that arrives late overwrite a newer one', async () => {
    await seedAccounts(env.DB)
    await applyOps(env.DB, args([op('places', 'p1', { name: 'New name' }, T0 + 500)]))
    await applyOps(env.DB, args([op('places', 'p1', { name: 'Old name' }, T0 + 100)]))
    expect((await row('places', 'p1'))!.name).toBe('New name')
    expect(await rev()).toBe(1) // the late edit changed nothing, so rev did not move
  })

  it('keeps both edits when two people change different fields of one row', async () => {
    await seedAccounts(env.DB)
    await applyOps(env.DB, args([op('places', 'p1', { name: 'NTUC' }, T0)]))
    await applyOps(env.DB, args([op('places', 'p1', { position: 'b' }, T0 - 50)], { userId: 'u-dad' }))
    expect(await row('places', 'p1')).toMatchObject({ name: 'NTUC', position: 'b' })
  })

  it('cannot be beaten by a timestamp from the future', async () => {
    await seedAccounts(env.DB)
    await applyOps(env.DB, args([op('places', 'p1', { name: 'Future' }, T0 + 3_600_000)], { now: T0 }))
    await applyOps(env.DB, args([op('places', 'p1', { name: 'Real edit' }, T0 + 10)], { now: T0 + 10 }))
    expect((await row('places', 'p1'))!.name).toBe('Real edit')
  })

  it('rejects an operation about another household\'s row without touching it, and still applies the later ones', async () => {
    await seedAccounts(env.DB)
    await applyOps(env.DB, args([op('places', 'p-flat', { name: 'Flat shop' })], { householdId: 'h-flat', userId: 'u-alex' }))
    const bad = op('places', 'p-flat', { name: 'Hijacked' })
    const good = op('places', 'p-ok', { name: 'Mine' })
    const res = await applyOps(env.DB, args([bad, good]))
    expect(res.rejected).toEqual([{ id: bad.id, reason: 'bad_reference', message: expect.any(String) }])
    expect(res.applied).toEqual([good.id])
    expect(await row('places', 'p-flat')).toMatchObject({ name: 'Flat shop', household_id: 'h-flat' })
    expect(await row('places', 'p-ok')).toMatchObject({ name: 'Mine' })
  })

  it('rejects a reference to a place from another household or one that does not exist', async () => {
    await seedAccounts(env.DB)
    await applyOps(env.DB, args([op('places', 'p-flat', { name: 'Flat shop' })], { householdId: 'h-flat', userId: 'u-alex' }))
    const cross = op('shops', 's1', { place_id: 'p-flat', name: 'Sneaky' })
    const missing = op('shops', 's2', { place_id: 'nope', name: 'Ghost' })
    const fine = op('places', 'p2', { name: 'Fine' })
    const res = await applyOps(env.DB, args([cross, missing, fine]))
    expect(res.rejected.map((r) => [r.id, r.reason])).toEqual([[cross.id, 'bad_reference'], [missing.id, 'bad_reference']])
    expect(res.applied).toEqual([fine.id])
    expect(await row('shops', 's1')).toBeNull()
  })

  it('accepts a reference to a row created earlier in the same batch, and rejects one to an item that does not exist', async () => {
    await seedAccounts(env.DB)
    const pl = op('places', 'p1', { name: 'Place' })
    const sh = op('shops', 's1', { place_id: 'p1', name: 'Shop' })
    expect((await applyOps(env.DB, args([pl, sh]))).rejected).toEqual([])
    const link = (id: string) => op('sources', sourceId('i1', 'p1', 's1'), { item_id: 'i1', place_id: 'p1', shop_id: 's1' }, T0, { id })
    // item i1 does not exist yet
    expect((await applyOps(env.DB, args([link('l-1')]))).rejected[0].reason).toBe('bad_reference')
  })

  it('rejects an unknown field, wrong version and missing required field, with explanations', async () => {
    await seedAccounts(env.DB)
    const a = op('places', 'p1', { name: 'x', household_id: 'h-flat' })
    const b = { ...op('places', 'p2', { name: 'y' }), v: 2 }
    const c = op('places', 'p3', { position: 'a' }) // new place with no name
    const d = op('places', 'p4', { name: 'ok' })
    const res = await applyOps(env.DB, args([a, b, c, d]))
    expect(res.rejected.map((r) => r.reason)).toEqual(['unknown_field', 'unsupported_version', 'missing_field'])
    expect(res.rejected.every((r) => r.message.length > 10)).toBe(true)
    expect(res.applied).toEqual([d.id])
  })

  it('lets a deleted link stay deleted when an older link arrives afterwards', async () => {
    await seedAccounts(env.DB)
    await applyOps(env.DB, args([op('places', 'p1', { name: 'P' }), op('items', 'i1', { name: 'Milk' })]))
    const id = sourceId('i1', 'p1', null)
    const keys = { item_id: 'i1', place_id: 'p1', shop_id: '' }
    await applyOps(env.DB, args([op('sources', id, {}, T0 + 500, { kind: 'delete' })]))
    await applyOps(env.DB, args([op('sources', id, keys, T0 + 100)]))
    expect((await row('sources', id))!.deleted_at).toBe(T0 + 500)
    await applyOps(env.DB, args([op('sources', id, keys, T0 + 900)]))
    expect((await row('sources', id))!.deleted_at).toBeNull()
  })

  it('gives two simultaneous requests different, increasing revs and loses nothing', async () => {
    await seedAccounts(env.DB)
    const [a, b] = await Promise.all([
      applyOps(env.DB, args([op('places', 'pa', { name: 'A' })], { userId: 'u-sam' })),
      applyOps(env.DB, args([op('places', 'pb', { name: 'B' })], { userId: 'u-dad' })),
    ])
    expect(a.applied).toHaveLength(1)
    expect(b.applied).toHaveLength(1)
    expect(await rev()).toBe(2)
    const revs = [(await row('places', 'pa'))!.rev, (await row('places', 'pb'))!.rev].sort()
    expect(revs).toEqual([1, 2])
  })

  it('does nothing and costs no rev for an empty batch', async () => {
    await seedAccounts(env.DB)
    expect(await applyOps(env.DB, args([]))).toEqual({ applied: [], rejected: [], changed: false })
    expect(await rev()).toBe(0)
  })

  it('stores the time each field was edited', async () => {
    await seedAccounts(env.DB)
    await applyOps(env.DB, args([op('places', 'p1', { name: 'NTUC' }, T0 + 5)]))
    expect(JSON.parse((await row('places', 'p1'))!.ft as string)).toEqual({ name: T0 + 5 })
  })
})

describe('entries and ticks', () => {
  const setup = async () => {
    await seedAccounts(env.DB)
    await applyOps(env.DB, args([op('places', 'p1', { name: 'NTUC' }), op('items', 'i1', { name: 'Milk' })]))
  }
  const entry = (id = 'e1') => op('entries', id, { item_id: 'i1', place_id: 'p1', shop_id: '', quantity: '2', status: 'to_buy', added_by: 'u-sam' })

  it('applies an entry and its tick in one batch with one rev', async () => {
    await setup()
    const before = await rev()
    const tick = op('ticks', 't1', { entry_id: 'e1', user_id: 'u-sam', ticked_at: T0, unticked_at: null, bought_note: '' })
    const res = await applyOps(env.DB, args([entry(), tick]))
    expect(res.rejected).toEqual([])
    expect(await rev()).toBe(before + 1)
    expect(await row('entries', 'e1')).toMatchObject({ item_id: 'i1', status: 'to_buy' })
    expect(await row('ticks', 't1')).toMatchObject({ entry_id: 'e1', user_id: 'u-sam' })
  })

  it('rejects an entry for an item of another household', async () => {
    await setup()
    await applyOps(env.DB, args([op('items', 'i-flat', { name: 'Flat milk' })], { householdId: 'h-flat', userId: 'u-alex' }))
    const bad = op('entries', 'e2', { item_id: 'i-flat', place_id: 'p1', shop_id: '', quantity: '', status: 'to_buy' })
    const res = await applyOps(env.DB, args([bad]))
    expect(res.rejected[0].reason).toBe('bad_reference')
    expect(await row('entries', 'e2')).toBeNull()
  })

  it('rejects a tick made in someone else\'s name', async () => {
    await setup()
    await applyOps(env.DB, args([entry()]))
    const fake = op('ticks', 't2', { entry_id: 'e1', user_id: 'u-dad', ticked_at: T0, unticked_at: null, bought_note: '' })
    const res = await applyOps(env.DB, args([fake], { userId: 'u-sam' }))
    expect(res.rejected[0].reason).toBe('bad_reference')
    expect(await row('ticks', 't2')).toBeNull()
  })

  it('rejects a tick for an entry that does not exist, and a category position for a missing category', async () => {
    await setup()
    const t = op('ticks', 't3', { entry_id: 'nope', user_id: 'u-sam', ticked_at: T0, unticked_at: null, bought_note: '' })
    const c = op('category_positions', 'p1|none|nope', { place_id: 'p1', shop_id: '', category_id: 'nope', position: 'a' })
    expect((await applyOps(env.DB, args([t, c]))).rejected.map((r) => r.reason)).toEqual(['bad_reference', 'bad_reference'])
  })

  it('needs a status when an entry is created', async () => {
    await setup()
    const noStatus = op('entries', 'e3', { item_id: 'i1', place_id: 'p1' })
    expect((await applyOps(env.DB, args([noStatus]))).rejected[0].reason).toBe('missing_field')
  })
})

describe('moving an item in a list', () => {
  it('applies a position change that carries the source keys, and keeps the later position', async () => {
    await seedAccounts(env.DB)
    await applyOps(env.DB, args([op('places', 'p1', { name: 'NTUC' }), op('items', 'i1', { name: 'Milk' })]))
    const key = { item_id: 'i1', place_id: 'p1', shop_id: '' }
    await applyOps(env.DB, args([op('sources', 'i1|p1|none', { ...key, position: 'a' })]))
    const res = await applyOps(env.DB, args([{ ...op('sources', 'i1|p1|none', { ...key, position: 'bi' }), ts: T0 + 5000 }]))
    expect(res.rejected).toEqual([])
    expect(await row('sources', 'i1|p1|none')).toMatchObject({ position: 'bi' })
  })
})
