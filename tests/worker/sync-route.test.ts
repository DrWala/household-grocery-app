import { env } from 'cloudflare:test'
import { beforeEach, describe, expect, it } from 'vitest'
import { createSession } from '../../src/server/sessions'
import { seedAccounts } from '../../src/server/seed'
import type { SyncRequest, SyncResponse } from '../../src/shared/sync/protocol'
import type { Op } from '../../src/shared/sync/types'
import { postJson } from './fixtures'

const as: Record<string, string> = {}
beforeEach(async () => {
  await seedAccounts(env.DB)
  for (const u of ['u-sam', 'u-dad', 'u-alex']) as[u] = `session=${await createSession(env.DB, { userId: u, deviceLabel: 'test', build: 1, now: Date.now() })}`
})

let n = 0
const place = (rowId: string, name: string): Op => ({ id: `op-${++n}`, v: 1, table: 'places', rowId, kind: 'upsert', fields: { name }, ts: Date.now() })

const sync = (who: string, over: Partial<SyncRequest> = {}) =>
  postJson('/api/sync', { householdId: 'h-home', since: 0, syncVersion: '', ops: [], build: 5, ...over }, { cookie: as[who] })
const body = async (res: Response) => (await res.json()) as SyncResponse
const syncVersion = async () => (await env.DB.prepare("SELECT sync_version AS v FROM households WHERE id = 'h-home'").first<{ v: string }>())!.v

describe('POST /api/sync', () => {
  it('needs a login and a household the person belongs to', async () => {
    expect((await postJson('/api/sync', { householdId: 'h-home', since: 0, syncVersion: '', ops: [], build: 5 })).status).toBe(401)
    const forbidden = await sync('u-alex')
    expect(forbidden.status).toBe(403)
    expect(await forbidden.json()).toEqual({ error: 'forbidden' })
    expect((await sync('u-sam', { householdId: 'h-nope' })).status).toBe(403)
  })

  it('shows one person\'s change to another only on their next pull', async () => {
    const first = await body(await sync('u-sam'))
    const v = first.syncVersion
    const dadBefore = await body(await sync('u-dad', { since: first.rev, syncVersion: v }))
    expect(dadBefore.rows).toEqual({})

    const sent = await body(await sync('u-sam', { since: first.rev, syncVersion: v, ops: [place('p1', 'NTUC')] }))
    expect(sent.applied).toHaveLength(1)
    expect(sent.rev).toBe(first.rev + 1)

    const dadAfter = await body(await sync('u-dad', { since: first.rev, syncVersion: v }))
    expect(dadAfter.rows.places).toHaveLength(1)
    expect(dadAfter.rows.places![0]).toMatchObject({ id: 'p1', name: 'NTUC', ft: expect.any(Object), rev: sent.rev })
    expect(dadAfter.full).toBe(false)
  })

  it('returns everything, marked full, for a phone that has never synced or has another version', async () => {
    await sync('u-sam', { ops: [place('p1', 'A'), place('p2', 'B')] })
    const fresh = await body(await sync('u-dad'))
    expect(fresh.full).toBe(true)
    expect(fresh.rows.places).toHaveLength(2)
    const stale = await body(await sync('u-dad', { since: fresh.rev, syncVersion: 'something-old' }))
    expect(stale.full).toBe(true)
    expect(stale.rows.places).toHaveLength(2)
  })

  it('returns everything when the phone claims to be ahead of the server', async () => {
    const v = await syncVersion()
    await sync('u-sam', { ops: [place('p1', 'A')] })
    const res = await body(await sync('u-dad', { since: 999, syncVersion: v }))
    expect(res.full).toBe(true)
    expect(res.rows.places).toHaveLength(1)
  })

  it('does a quiet sync with nothing to send and nothing new', async () => {
    const v = await syncVersion()
    const res = await body(await sync('u-sam', { since: 0, syncVersion: v }))
    expect(res).toMatchObject({ rows: {}, applied: [], rejected: [], full: false, blocked: false, rev: 0 })
    expect(typeof res.serverTime).toBe('number')
  })

  it('sends the same operations twice with no change the second time', async () => {
    const v = await syncVersion()
    const ops = [place('p1', 'NTUC')]
    const a = await body(await sync('u-sam', { syncVersion: v, ops }))
    const b = await body(await sync('u-sam', { since: a.rev, syncVersion: v, ops }))
    expect(b.rev).toBe(a.rev)
    expect(b.applied).toEqual(a.applied)
    expect(b.rows).toEqual({})
  })

  it('includes deleted rows so other phones learn of them', async () => {
    const v = await syncVersion()
    const link = (id: string, kind: 'upsert' | 'delete', ts: number): Op => ({ id, v: 1, table: 'sources', rowId: 'i1|p1|none', kind, fields: kind === 'upsert' ? { item_id: 'i1', place_id: 'p1', shop_id: '' } : {}, ts })
    const t = Date.now()
    const setup = await body(await sync('u-sam', { syncVersion: v, ops: [place('p1', 'P'), { id: 'oi', v: 1, table: 'items', rowId: 'i1', kind: 'upsert', fields: { name: 'Milk' }, ts: t }, link('l1', 'upsert', t)] }))
    const gone = await body(await sync('u-sam', { since: setup.rev, syncVersion: v, ops: [link('l2', 'delete', t + 10)] }))
    const dad = await body(await sync('u-dad', { since: setup.rev, syncVersion: v }))
    expect(gone.rows.sources![0]).toMatchObject({ id: 'i1|p1|none', deleted_at: expect.any(Number) })
    expect(dad.rows.sources![0].deleted_at).not.toBeNull()
  })

  it('refuses more than 25 operations and applies none of them', async () => {
    const ops = Array.from({ length: 26 }, (_, i) => place(`p${i}`, `P${i}`))
    const res = await sync('u-sam', { ops })
    expect(res.status).toBe(413)
    expect((await env.DB.prepare('SELECT COUNT(*) AS c FROM places').first<{ c: number }>())!.c).toBe(0)
  })

  it('rejects a malformed request', async () => {
    expect((await sync('u-sam', { since: 'x' as unknown as number })).status).toBe(400)
    expect((await sync('u-sam', { ops: 'x' as unknown as Op[] })).status).toBe(400)
    const notJson = await postJson('/api/sync', 'not json{', { cookie: as['u-sam'] })
    expect(notJson.status).toBe(400)
  })

  it('reports rejected operations and still applies the ones after them', async () => {
    const bad = { ...place('p1', 'x'), table: 'users' }
    const good = place('p2', 'Fine')
    const res = await body(await sync('u-sam', { ops: [bad as unknown as Op, good] }))
    expect(res.rejected).toHaveLength(1)
    expect(res.rejected[0].reason).toBe('unknown_table')
    expect(res.applied).toEqual([good.id])
  })

  it('remembers which build each device runs', async () => {
    await sync('u-sam', { build: 42 })
    const row = await env.DB.prepare('SELECT build_number FROM sessions WHERE user_id = ?').bind('u-sam').first<{ build_number: number }>()
    expect(row!.build_number).toBe(42)
  })

  describe('minimum build', () => {
    beforeEach(async () => { await env.DB.prepare('UPDATE app_config SET minimum_build = 10').run() })

    it('still applies the operations of an out-of-date app but sends it no new data', async () => {
      const v = await syncVersion()
      await sync('u-dad', { build: 20, syncVersion: v, ops: [place('p-dad', 'Dad place')] })
      const op = place('p-old', 'From old app')
      const res = await body(await sync('u-sam', { build: 5, since: 0, syncVersion: v, ops: [op] }))
      expect(res.blocked).toBe(true)
      expect(res.minimumBuild).toBe(10)
      expect(res.applied).toEqual([op.id])
      expect(res.rows).toEqual({})
      expect(res.full).toBe(false)
      expect((await env.DB.prepare("SELECT 1 AS x FROM places WHERE id = 'p-old'").first())).not.toBeNull()
    })

    it('lets an up-to-date app through', async () => {
      const res = await body(await sync('u-sam', { build: 10 }))
      expect(res.blocked).toBe(false)
      expect(res.minimumBuild).toBe(10)
    })
  })
})
