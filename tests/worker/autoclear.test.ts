import { env } from 'cloudflare:test'
import { describe, expect, it } from 'vitest'
import { autoClear, autoClearQuietly } from '../../src/server/sync/autoclear'
import { applyOps } from '../../src/server/sync/apply'
import { seedAccounts } from '../../src/server/seed'
import { createSession } from '../../src/server/sessions'
import type { SyncResponse } from '../../src/shared/sync/protocol'
import type { Op } from '../../src/shared/sync/types'
import { DAY, T0, postJson } from './fixtures'

let n = 0
const op = (table: Op['table'], rowId: string, fields: Op['fields'], ts = T0): Op => ({ id: `op-${++n}`, v: 1, table, rowId, kind: 'upsert', fields, ts })
const NOW = T0 + 30 * DAY

async function basket(entryId: string, tickedAt: number, extra: { unticked?: number; household?: string; user?: string; at?: number; arrive?: number } = {}) {
  const at = extra.at ?? T0
  const household = extra.household ?? 'h-home'
  const user = extra.user ?? 'u-sam'
  const ops = [
    op('places', `p-${household}`, { name: 'NTUC' }, at), op('items', `i-${household}`, { name: 'Milk' }, at),
    op('entries', entryId, { item_id: `i-${household}`, place_id: `p-${household}`, shop_id: '', quantity: '1', status: 'in_basket', added_by: user }, at),
    op('ticks', `t-${entryId}`, { entry_id: entryId, user_id: user, ticked_at: tickedAt, unticked_at: extra.unticked ?? null, bought_note: '' }, at),
  ]
  await applyOps(env.DB, { householdId: household, userId: user, ops, now: extra.arrive ?? Math.max(at, Math.min(tickedAt, NOW)) })
}
const row = (table: string, id: string) => env.DB.prepare(`SELECT * FROM ${table} WHERE id = ?`).bind(id).first<Record<string, unknown>>()
const rev = async (h = 'h-home') => (await env.DB.prepare('SELECT rev FROM households WHERE id = ?').bind(h).first<{ rev: number }>())!.rev

describe('autoClear', () => {
  it('clears an entry ticked 8 days ago but not one ticked 6 days ago', async () => {
    await seedAccounts(env.DB)
    await basket('old', NOW - 8 * DAY)
    await basket('recent', NOW - 6 * DAY)
    expect(await autoClear(env.DB, 'h-home', NOW)).toEqual({ cleared: 1 })
    expect(await row('entries', 'old')).toMatchObject({ status: 'cleared', clear_reason: 'auto', cleared_at: NOW })
    expect(await row('entries', 'recent')).toMatchObject({ status: 'in_basket', clear_reason: '' })
  })

  it('leaves an entry alone when its old tick was un-ticked, and one that was never ticked', async () => {
    await seedAccounts(env.DB)
    await basket('unticked', NOW - 9 * DAY, { unticked: NOW - 8 * DAY })
    await env.DB.prepare("INSERT INTO entries (id, household_id, item_id, place_id, status, rev, updated_at, updated_by) VALUES ('open', 'h-home', 'i-h-home', 'p-h-home', 'to_buy', 1, 0, 'u-sam')").run()
    expect((await autoClear(env.DB, 'h-home', NOW)).cleared).toBe(0)
    expect((await row('entries', 'unticked'))!.status).toBe('in_basket')
    expect((await row('entries', 'open'))!.status).toBe('to_buy')
  })

  it('uses the valid tick when an entry has two ticks and the old one was un-ticked', async () => {
    await seedAccounts(env.DB)
    await basket('two', NOW - 9 * DAY, { unticked: NOW - 8 * DAY })
    await applyOps(env.DB, { householdId: 'h-home', userId: 'u-dad', now: NOW, ops: [op('ticks', 't-two-b', { entry_id: 'two', user_id: 'u-dad', ticked_at: NOW - 1 * DAY, unticked_at: null, bought_note: '' })] })
    expect((await autoClear(env.DB, 'h-home', NOW)).cleared).toBe(0)
  })

  it('moves rev once so other phones learn of it, and does not move it when nothing clears', async () => {
    await seedAccounts(env.DB)
    await basket('a', NOW - 8 * DAY)
    await basket('b', NOW - 10 * DAY)
    const before = await rev()
    await autoClear(env.DB, 'h-home', NOW)
    expect(await rev()).toBe(before + 1)
    expect((await row('entries', 'a'))!.rev).toBe(before + 1)
    expect((await row('entries', 'b'))!.rev).toBe(before + 1)
    await autoClear(env.DB, 'h-home', NOW + 2 * 60 * 60 * 1000)
    expect(await rev()).toBe(before + 1)
  })

  it('runs at most once an hour', async () => {
    await seedAccounts(env.DB)
    await basket('a', NOW - 8 * DAY)
    await autoClear(env.DB, 'h-home', NOW)
    await basket('b', NOW - 20 * DAY)
    expect((await autoClear(env.DB, 'h-home', NOW + 30 * 60 * 1000)).cleared).toBe(0)
    expect((await row('entries', 'b'))!.status).toBe('in_basket')
    expect((await autoClear(env.DB, 'h-home', NOW + 61 * 60 * 1000)).cleared).toBe(1)
  })

  it('does not touch another household', async () => {
    await seedAccounts(env.DB)
    await basket('mine', NOW - 8 * DAY)
    await basket('theirs', NOW - 8 * DAY, { household: 'h-flat', user: 'u-alex' })
    await autoClear(env.DB, 'h-home', NOW)
    expect((await row('entries', 'theirs'))!.status).toBe('in_basket')
    expect(await rev('h-flat')).toBe(1)
  })

  it('happens during a sync, with the test clock moved forward 8 days', async () => {
    await seedAccounts(env.DB)
    const cookie = `session=${await createSession(env.DB, { userId: 'u-dad', deviceLabel: 'test', build: 1, now: Date.now() })}`
    const base = Date.now()
    await basket('x', base, { at: base })
    await env.DB.prepare('UPDATE app_config SET clock_offset_ms = ?').bind(8 * DAY + 1000).run()
    const since = await rev()
    const v = (await env.DB.prepare("SELECT sync_version AS v FROM households WHERE id = 'h-home'").first<{ v: string }>())!.v
    const res = await postJson('/api/sync', { householdId: 'h-home', since, syncVersion: v, ops: [], build: 1 }, { cookie })
    const body = (await res.json()) as SyncResponse
    expect(body.rows.entries?.map((e) => [e.id, e.status, e.clear_reason])).toEqual([['x', 'cleared', 'auto']])
    expect(body.rev).toBe(since + 1)
  })
})

describe('autoClear and wrong phone clocks', () => {
  it('does not clear at once what a phone with its clock a month behind just ticked', async () => {
    await seedAccounts(env.DB)
    await basket('slow-phone', NOW - 40 * DAY, { arrive: NOW - 1000 }) // the tick reached the server just now
    expect((await autoClear(env.DB, 'h-home', NOW)).cleared).toBe(0)
    expect((await row('entries', 'slow-phone'))!.status).toBe('in_basket')
  })
  it('still clears, 7 days after it arrived, what a phone with its clock ahead ticked', async () => {
    await seedAccounts(env.DB)
    await basket('fast-phone', NOW + 60 * DAY, { arrive: NOW - 8 * DAY })
    expect((await autoClear(env.DB, 'h-home', NOW)).cleared).toBe(1)
  })
})

describe('autoClear with a big backlog', () => {
  it('clears everything expired in one run, not just the first 100', async () => {
    await seedAccounts(env.DB)
    for (let i = 0; i < 130; i++) await basket(`bulk-${i}`, NOW - 9 * DAY)
    expect(await autoClear(env.DB, 'h-home', NOW)).toEqual({ cleared: 130 })
    const left = await env.DB.prepare("SELECT COUNT(*) AS n FROM entries WHERE status = 'in_basket'").first<{ n: number }>()
    expect(left!.n).toBe(0)
  }, 60_000)
})

describe('autoClearQuietly', () => {
  it('never throws, and leaves a log entry (no names or ids) when the clearing fails', async () => {
    await seedAccounts(env.DB)
    const broken = new Proxy(env.DB, { get: (target, prop) => prop === 'prepare'
      ? (sql: string) => { if (sql.includes('last_autoclear_at')) throw new Error('boom'); return target.prepare(sql) }
      : Reflect.get(target, prop).bind?.(target) ?? Reflect.get(target, prop) }) as D1Database
    expect(await autoClearQuietly(broken, 'h-home', NOW)).toEqual({ cleared: 0 })
    const logged = await env.DB.prepare("SELECT level, event, details FROM logs WHERE event = 'autoclear_failed'").all<{ level: string; event: string; details: string }>()
    expect(logged.results).toHaveLength(1)
    expect(logged.results[0].level).toBe('error')
    expect(logged.results[0].details).not.toMatch(/h-home|boom/)
  })
})

