import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { GroceryDb } from '../../src/client/db/db'
import { countPending } from '../../src/client/db/outbox'
import { mutate } from '../../src/client/db/mutate'
import { createSyncEngine, type SyncEngine } from '../../src/client/sync/engine'
import type { Rejection, SyncRequest, SyncResponse } from '../../src/shared/sync/protocol'
import type { Op, Row } from '../../src/shared/sync/types'

let db: GroceryDb
let n = 0
let k = 0
const op = (rowId: string, name: string, ts = Date.now()): Op => ({ id: `op-${++k}`, v: 1, table: 'places', rowId, kind: 'upsert', fields: { name }, ts })
const serverRow = (id: string, name: string, rev: number, over: Partial<Row> = {}): Row => ({
  id, household_id: 'h1', rev, updated_at: 1, updated_by: 'u2', deleted_at: null, ft: { name: 1 }, name, position: '', show_at_home: false, hidden_at: null, ...over,
})

type Reply = (req: SyncRequest) => Response | Promise<Response> | Partial<SyncResponse>
function setup(reply: Reply = () => ({})) {
  const requests: SyncRequest[] = []
  const events: unknown[] = []
  const fetch = vi.fn(async (_url: string, init: RequestInit) => {
    const req = JSON.parse(init.body as string) as SyncRequest
    requests.push(req)
    const r = await reply(req)
    if (r instanceof Response) return r
    const body: SyncResponse = {
      rev: 0, syncVersion: 'v1', full: false, rows: {}, applied: req.ops.map((o) => o.id), rejected: [], minimumBuild: 0, blocked: false, serverTime: 1, ...r,
    }
    return new Response(JSON.stringify(body), { status: 200 })
  })
  const engine = createSyncEngine({ fetch: fetch as unknown as typeof globalThis.fetch, db, now: () => Date.now(), build: 5, onEvent: (e) => events.push(e) })
  return { engine, fetch, requests, events }
}

beforeEach(async () => {
  db = new GroceryDb(`engine-${++n}-${Math.random()}`)
  await db.meta.put({ key: 'login', value: { user: { id: 'u1', name: 'Sam' }, households: [{ id: 'h1', name: 'Home' }] } })
})
afterEach(() => { vi.useRealTimers() })

/** Lets IndexedDB (which runs on real event-loop turns) finish what fake timers just started. */
const settle = async () => { for (let i = 0; i < 30; i++) await new Promise((r) => setImmediate(r)) }

describe('sending', () => {
  it('sends waiting changes in the order they were made and clears them once applied', async () => {
    const { engine, requests } = setup()
    const a = op('p1', 'A'), b = op('p2', 'B')
    await mutate(db, 'h1', 'u1', [a])
    await mutate(db, 'h1', 'u1', [b])
    const res = await engine.syncNow('h1')
    expect(res.ok).toBe(true)
    expect(requests[0].ops.map((o) => o.id)).toEqual([a.id, b.id])
    expect(await countPending(db, 'h1')).toBe(0)
    expect(engine.status$.get()).toMatchObject({ state: 'synced', waiting: 0 })
  })

  it('removes a rejected change, tells the person in plain words, and still sends the rest', async () => {
    const bad = op('p1', 'Bad'), good = op('p2', 'Good')
    const rejected: Rejection = { id: bad.id, reason: 'bad_reference', message: 'This change pointed at something that no longer exists, so it was skipped.' }
    const { engine, requests } = setup((req) => req.ops.length ? { applied: [good.id], rejected: [rejected] } : {})
    await mutate(db, 'h1', 'u1', [bad, good])
    await engine.syncNow('h1')
    expect(await countPending(db, 'h1')).toBe(0)
    const notices = (await db.meta.get('notices'))!.value as Array<{ message: string }>
    expect(notices[0].message).toContain('no longer exists')
    expect(requests.length).toBe(2) // then one more round to refresh from the server
  })

  it('sends 30 queued changes as 25 and then 5', async () => {
    const { engine, requests } = setup()
    for (let i = 0; i < 30; i++) await mutate(db, 'h1', 'u1', [op(`p${i}`, `P${i}`)])
    await engine.syncNow('h1')
    expect(requests.map((r) => r.ops.length)).toEqual([25, 5])
    expect(await countPending(db, 'h1')).toBe(0)
  })

  it('sends its position, version and build with every request, and remembers the new position', async () => {
    const { engine, requests } = setup(() => ({ rev: 7, syncVersion: 'v9' }))
    await engine.syncNow('h1')
    await engine.syncNow('h1')
    expect(requests[0]).toMatchObject({ householdId: 'h1', since: 0, syncVersion: '', build: 5 })
    expect(requests[1]).toMatchObject({ since: 7, syncVersion: 'v9' })
  })
})

describe('receiving', () => {
  it('stores rows from other people', async () => {
    const { engine } = setup(() => ({ rev: 1, rows: { places: [serverRow('p9', 'From Dad', 1)] } }))
    await engine.syncNow('h1')
    expect(await db.places.get('p9')).toMatchObject({ name: 'From Dad', rev: 1 })
  })

  it('keeps a change made during the sync on screen over what was pulled (rebase)', async () => {
    let first = true
    const { engine, requests } = setup(async () => {
      if (!first) return {}
      first = false
      await mutate(db, 'h1', 'u1', [op('p1', 'My edit', Date.now() + 5)]) // typed while the request was on its way
      return { rev: 1, rows: { places: [serverRow('p1', 'Server name', 1)] } }
    })
    await engine.syncNow('h1')
    expect((await db.places.get('p1'))!.name).toBe('My edit')
    expect(requests[1].ops).toHaveLength(1) // and it was sent in the next round
  })

  it('replaces local rows on a full copy, but not a change made meanwhile', async () => {
    let first = true
    const { engine, requests } = setup(async () => {
      if (!first) return {}
      first = false
      await mutate(db, 'h1', 'u1', [op('p1', 'Mine')])
      return { full: true, rev: 4, rows: { places: [serverRow('p2', 'Server only', 4)] } }
    })
    await db.places.put(serverRow('stale', 'Gone from server', 1))
    await engine.syncNow('h1')
    expect(await db.places.get('stale')).toBeUndefined()
    expect(await db.places.get('p2')).toBeDefined()
    expect(await db.places.get('p1')).toBeDefined()
    expect(requests[1].ops).toHaveLength(1)
  })

  it('does not move forward when the app is too old to be sent data', async () => {
    const { engine } = setup((req) => req.ops.length ? { blocked: true, rev: 9, minimumBuild: 50 } : { blocked: true, rev: 9, minimumBuild: 50 })
    await mutate(db, 'h1', 'u1', [op('p1', 'A')])
    await engine.syncNow('h1')
    expect(engine.status$.get().state).toBe('update_required')
    expect(await countPending(db, 'h1')).toBe(0) // its changes were still sent first
    expect((await db.meta.get('sync:h1'))).toBeUndefined()
  })
})

describe('failing', () => {
  it('keeps changes and reports offline when the network is down', async () => {
    const { engine, fetch } = setup()
    fetch.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    await mutate(db, 'h1', 'u1', [op('p1', 'A'), op('p2', 'B')])
    const res = await engine.syncNow('h1')
    expect(res).toMatchObject({ ok: false, reason: 'offline' })
    expect(engine.status$.get()).toMatchObject({ state: 'offline', waiting: 2 })
    expect(await countPending(db, 'h1')).toBe(2)
  })

  it('retries automatically after a failure, waiting longer each time up to a minute', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'setInterval'] })
    const { engine, fetch } = setup()
    fetch.mockRejectedValue(new TypeError('offline'))
    await mutate(db, 'h1', 'u1', [op('p1', 'A')])
    await engine.syncNow('h1')
    expect(fetch).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(2000)
    await settle()
    expect(fetch).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(3000)
    await settle()
    expect(fetch).toHaveBeenCalledTimes(2) // next wait is 4 seconds
    await vi.advanceTimersByTimeAsync(1000)
    await settle()
    expect(fetch).toHaveBeenCalledTimes(3)
    engine.stop()
  })

  it('lets a manual sync ignore the wait', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'setInterval'] })
    const { engine, fetch } = setup()
    fetch.mockRejectedValueOnce(new TypeError('offline'))
    await engine.syncNow('h1')
    const res = await engine.syncNow('h1')
    expect(res.ok).toBe(true)
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it('shows a problem for a server error without losing changes', async () => {
    const { engine } = setup(() => new Response('{"error":"server_error"}', { status: 500 }))
    await mutate(db, 'h1', 'u1', [op('p1', 'A')])
    const res = await engine.syncNow('h1')
    expect(res).toMatchObject({ ok: false, reason: 'error' })
    expect(engine.status$.get()).toMatchObject({ state: 'error', waiting: 1 })
    expect(engine.status$.get().lastError).toMatch(/500/)
  })

  it('wipes everything on 401 (signed out)', async () => {
    const { engine } = setup(() => new Response('{"error":"unauthenticated"}', { status: 401 }))
    await mutate(db, 'h1', 'u1', [op('p1', 'A')])
    await engine.syncNow('h1')
    expect(engine.status$.get().state).toBe('signed_out')
    expect(await db.places.count()).toBe(0)
    expect(await db.outbox.count()).toBe(0)
    expect(await db.meta.get('login')).toBeUndefined()
  })

  it('wipes only that household on 403 (removed from it)', async () => {
    const { engine } = setup((req) => (req.householdId === 'h1' ? new Response('{"error":"forbidden"}', { status: 403 }) : {}))
    await mutate(db, 'h1', 'u1', [op('p1', 'A')])
    await mutate(db, 'h2', 'u1', [op('p2', 'B')])
    const res = await engine.syncNow('h1')
    expect(res).toMatchObject({ ok: false, reason: 'forbidden' })
    expect(await db.places.get('p1')).toBeUndefined()
    expect(await db.places.get('p2')).toBeDefined()
    expect(await countPending(db, 'h2')).toBe(1)
    expect(engine.status$.get().state).not.toBe('signed_out')
  })
})

describe('concurrency and triggers', () => {
  it('makes one request when asked twice at once', async () => {
    let release!: () => void
    const gate = new Promise<void>((r) => { release = r })
    const { engine, fetch } = setup(async () => { await gate; return {} })
    const a = engine.syncNow('h1'), b = engine.syncNow('h1')
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1))
    release()
    await Promise.all([a, b])
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  describe('when started', () => {
    let engine: SyncEngine
    let fetch: ReturnType<typeof setup>['fetch']
    beforeEach(() => { ({ engine, fetch } = setup()) })
    afterEach(() => engine.stop())

    it('syncs on start, when the app comes back, and when the network returns', async () => {
      engine.start(() => 'h1')
      await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1))
      document.dispatchEvent(new Event('visibilitychange'))
      await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(2))
      window.dispatchEvent(new Event('online'))
      await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(3))
    })

    it('syncs shortly after a change, once for a burst of changes', async () => {
      engine.start(() => 'h1')
      await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1))
      await vi.waitFor(() => expect(engine.status$.get().lastSync).not.toBeNull()) // the opening sync has finished, so a change starts a new one
      await mutate(db, 'h1', 'u1', [op('p1', 'A')])
      await mutate(db, 'h1', 'u1', [op('p2', 'B')])
      await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(2), { timeout: 4000 })
      await new Promise((r) => setTimeout(r, 500))
      expect(fetch).toHaveBeenCalledTimes(2)
    })

    it('never polls: a minute with nothing happening sends nothing and schedules nothing', async () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'setInterval'] })
      engine.start(() => 'h1')
      await vi.advanceTimersByTimeAsync(0)
      await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1))
      expect(vi.getTimerCount()).toBe(0)
      await vi.advanceTimersByTimeAsync(60_000)
      expect(fetch).toHaveBeenCalledTimes(1)
    })

    it('stops reacting after stop()', async () => {
      engine.start(() => 'h1')
      await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1))
      engine.stop()
      window.dispatchEvent(new Event('online'))
      await new Promise((r) => setTimeout(r, 50))
      expect(fetch).toHaveBeenCalledTimes(1)
    })
  })
})

describe('review fixes', () => {
  it('does not wipe anything for a 403 that is not the server saying "forbidden" (a proxy or filter)', async () => {
    const { engine } = setup(() => new Response('<html>blocked</html>', { status: 403 }))
    await mutate(db, 'h1', 'u1', [op('p1', 'A')])
    const res = await engine.syncNow('h1')
    expect(res).toMatchObject({ ok: false, reason: 'error' })
    expect(await countPending(db, 'h1')).toBe(1)
    expect(await db.places.get('p1')).toBeDefined()
  })

  it('does not sign out for a 401 that is not the server saying "unauthenticated"', async () => {
    const { engine } = setup(() => new Response('captive portal', { status: 401 }))
    await mutate(db, 'h1', 'u1', [op('p1', 'A')])
    await engine.syncNow('h1')
    expect(engine.status$.get().state).toBe('error')
    expect(await db.places.count()).toBe(1)
  })

  it('tells the app when the person was removed from a household', async () => {
    const removed: string[] = []
    const requests: SyncRequest[] = []
    const engine = createSyncEngine({
      fetch: (async (_u: string, init: RequestInit) => { requests.push(JSON.parse(init.body as string)); return new Response('{"error":"forbidden"}', { status: 403 }) }) as unknown as typeof fetch,
      db, now: () => Date.now(), build: 5, onEvent() {}, onRemoved: (h) => removed.push(h),
    })
    await engine.syncNow('h1')
    expect(removed).toEqual(['h1'])
  })

  it('shows a problem, and retries, when the server answers with something that is not JSON', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'setInterval'] })
    const { engine } = setup(() => new Response('<html>wifi login</html>', { status: 200 }))
    await mutate(db, 'h1', 'u1', [op('p1', 'A')])
    const res = await engine.syncNow('h1')
    expect(res).toMatchObject({ ok: false, reason: 'error' })
    expect(engine.status$.get().state).toBe('error')
    expect(vi.getTimerCount()).toBe(1)
    expect(await countPending(db, 'h1')).toBe(1)
    engine.stop()
  })

  it('also sends waiting changes of a household that is not the active one', async () => {
    const { engine, requests } = setup()
    await mutate(db, 'h2', 'u1', [{ ...op('p2', 'Other'), id: 'other-op' }])
    engine.start(() => 'h1')
    await vi.waitFor(() => expect(requests.map((r) => r.householdId).sort()).toEqual(['h1', 'h2']))
    expect(await countPending(db, 'h2')).toBe(0)
    engine.stop()
  })

  it('counts waiting changes across every household', async () => {
    const { engine, fetch } = setup()
    fetch.mockRejectedValue(new TypeError('offline'))
    await mutate(db, 'h1', 'u1', [op('p1', 'A')])
    await mutate(db, 'h2', 'u1', [op('p2', 'B')])
    await engine.syncNow('h1')
    expect(engine.status$.get().waiting).toBe(2)
    engine.stop()
  })
})
