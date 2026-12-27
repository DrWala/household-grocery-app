import { env } from 'cloudflare:test'
import { beforeEach, describe, expect, it } from 'vitest'
import app from '../../src/worker'
import { recordLogs } from '../../src/server/logs'
import { createSession } from '../../src/server/sessions'
import { seedAccounts } from '../../src/server/seed'
import { DAY, ORIGIN, T0, postJson } from './fixtures'

let cookie = ''
beforeEach(async () => {
  await seedAccounts(env.DB)
  cookie = `session=${await createSession(env.DB, { userId: 'u-sam', deviceLabel: 'test', build: 1, now: Date.now() })}`
})

const ev = (event = 'sync.failed', over: Record<string, unknown> = {}) => ({ level: 'warn' as const, event, at: T0, ...over })
const rec = (events: unknown[], now = T0 + 1000, sessionId = 's1') =>
  recordLogs(env.DB, { userId: 'u-sam', sessionId, build: 7, events: events as never, now })
const all = async () => (await env.DB.prepare('SELECT * FROM logs ORDER BY created_at, id').all<Record<string, unknown>>()).results

describe('recordLogs', () => {
  it('stores events with the person, device session and build', async () => {
    expect(await rec([ev('sync.failed', { details: { status: 500, online: true, reason: 'timeout' } })])).toEqual({ stored: 1 })
    const [row] = await all()
    expect(row).toMatchObject({ user_id: 'u-sam', session_id: 's1', build_number: 7, level: 'warn', event: 'sync.failed', created_at: T0 + 1000 })
    expect(JSON.parse(row.details as string)).toMatchObject({ status: 500, online: true, reason: 'timeout' })
  })

  it('drops the 201st event of a day for one device, but not for another or the next day', async () => {
    const many = Array.from({ length: 100 }, () => ev()) // 100 is the most one request may carry
    expect((await rec(many)).stored).toBe(100)
    expect((await rec(many)).stored).toBe(100)
    expect((await rec(many)).stored).toBe(0)
    expect((await rec(many, T0 + 1000, 's2')).stored).toBe(100)
    expect((await rec(many, T0 + DAY + 5000)).stored).toBe(100)
  })

  it('deletes rows older than 30 days, a few at a time', async () => {
    for (let i = 0; i < 30; i++)
      await env.DB.prepare("INSERT INTO logs (id, level, event, created_at) VALUES (?, 'info', 'old', ?)").bind(`old${i}`, T0 - 31 * DAY).run()
    await rec([ev()])
    const left = (await env.DB.prepare("SELECT COUNT(*) AS c FROM logs WHERE event = 'old'").first<{ c: number }>())!.c
    expect(left).toBe(10) // 20 removed per call
  })

  it('drops detail keys that are not plain labels, and cuts long text', async () => {
    await rec([ev('x.y', { details: { 'item name': 'Milk', ok_key: 'word '.repeat(100), n: 3, nested: { a: 1 } } })])
    const details = JSON.parse((await all())[0].details as string)
    expect(Object.keys(details).sort()).toEqual(['n', 'ok_key'])
    expect(details.ok_key).toHaveLength(200)
  })

  it('refuses events with bad levels or names', async () => {
    expect((await rec([ev('Bad Name'), ev('x', { level: 'fatal' }), ev('ok.name'), 'junk', null])).stored).toBe(1)
  })

  it('never stores anything shaped like an invite code or a token', async () => {
    await rec([ev('x', { details: { a: 'ABCD-EFGH-JKM', b: 'z'.repeat(40), c: 'Failed with status 500' } })])
    const details = JSON.parse((await all())[0].details as string)
    expect(details).toEqual({ c: 'Failed with status 500' })
  })
})

describe('POST /api/logs', () => {
  it('needs a login and stores what a device sends', async () => {
    expect((await postJson('/api/logs', { build: 3, events: [ev()] })).status).toBe(401)
    const res = await postJson('/api/logs', { build: 3, events: [ev()] }, { cookie })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ stored: 1 })
    expect((await all())[0]).toMatchObject({ user_id: 'u-sam', build_number: 3 })
  })

  it('rejects a malformed body', async () => {
    expect((await postJson('/api/logs', { build: 3, events: 'x' }, { cookie })).status).toBe(400)
  })
})

/** A database that fails on statements matching `pattern`. */
function failing(pattern: RegExp): D1Database {
  return new Proxy(env.DB, {
    get(target, prop) {
      if (prop === 'prepare') return (sql: string) => { if (pattern.test(sql)) throw new Error('boom'); return target.prepare(sql) }
      const v = (target as unknown as Record<string | symbol, unknown>)[prop]
      return typeof v === 'function' ? (v as (...a: unknown[]) => unknown).bind(target) : v
    },
  })
}

describe('errors', () => {
  it('turns an unexpected error into a 500 and a log row without details', async () => {
    const res = await app.request('http://localhost/api/sync', {
      method: 'POST', headers: { 'content-type': 'application/json', origin: ORIGIN, cookie },
      body: JSON.stringify({ householdId: 'h-home', since: 0, syncVersion: '', ops: [], build: 1 }),
    }, { ...env, DB: failing(/FROM households WHERE id/) })
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ error: 'server_error' })
    const row = (await all()).find((r) => r.level === 'error')!
    expect(row.event).toBe('server.error')
    expect(JSON.parse(row.details as string)).toEqual({ route: '/api/sync', name: 'Error' })
  })

  it('does not change a sync response when logging fails', async () => {
    const bad = { id: 'x1', v: 1, table: 'users', rowId: 'r', kind: 'upsert', fields: {}, ts: 1 }
    const send = (db: D1Database) => app.request('http://localhost/api/sync', {
      method: 'POST', headers: { 'content-type': 'application/json', origin: ORIGIN, cookie },
      body: JSON.stringify({ householdId: 'h-home', since: 0, syncVersion: '', ops: [bad], build: 1 }),
    }, { ...env, DB: db })
    const ok = await send(env.DB)
    const withBrokenLogs = await send(failing(/INTO logs/))
    expect(withBrokenLogs.status).toBe(200)
    const strip = (j: Record<string, unknown>) => ({ ...j, serverTime: 0 })
    expect(strip((await withBrokenLogs.json()) as never)).toEqual(strip((await ok.json()) as never))
    expect((await all()).some((r) => r.event === 'sync.rejected')).toBe(true) // the working run did log it
  })
})
