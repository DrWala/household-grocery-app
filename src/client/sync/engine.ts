import { applyOp } from '../../shared/sync/merge'
import { MAX_OPS_PER_SYNC, type SyncRequest, type SyncResponse } from '../../shared/sync/protocol'
import { SYNCED_TABLES, type Row } from '../../shared/sync/types'
import type { ClientEvent } from '../diagnostics/types'
import type { GroceryDb } from '../db/db'
import { peekBatch } from '../db/outbox'
import { wipeAll, wipeHousehold } from '../db/mutate'
import { createStatusStore, type StatusStore } from './status'
import { installTriggers } from './triggers'

export type SyncResult =
  | { ok: true; sent: number; pulled: number }
  | { ok: false; reason: 'offline' | 'signed_out' | 'forbidden' | 'error' }

export type SyncEngine = {
  syncNow(householdId: string): Promise<SyncResult>
  status$: StatusStore
  start(getActiveHousehold: () => string | null): void
  stop(): void
}

type Deps = {
  fetch: typeof fetch; db: GroceryDb; now: () => number; build: number; onEvent: (e: ClientEvent) => void
  /** The server says this person is no longer in the household (its local data was just deleted). */
  onRemoved?: (householdId: string) => void
}
type Position = { rev: number; syncVersion: string }
type Notice = { id: string; householdId: string; message: string; at: number }

const RETRY_DELAYS = [2000, 4000, 8000, 16000, 32000, 60000]
const MAX_ROUNDS = 50

export function createSyncEngine(deps: Deps): SyncEngine {
  const { db } = deps
  const store = createStatusStore()
  const inflight = new Map<string, Promise<SyncResult>>()
  const retryTimers = new Map<string, ReturnType<typeof setTimeout>>()
  const failures = new Map<string, number>()
  let stopTriggers: (() => void) | null = null
  let active: string | null = null

  const event = (level: ClientEvent['level'], name: string, details?: ClientEvent['details']) =>
    deps.onEvent({ level, event: name, details, at: deps.now() })

  async function refreshWaiting(_householdId?: string) {
    store.set({ waiting: await db.outbox.count() })
  }

  function clearRetry(householdId: string) {
    clearTimeout(retryTimers.get(householdId))
    retryTimers.delete(householdId)
  }

  /** After a failure, try again later, waiting longer each time. A manual sync does not wait for this. */
  function scheduleRetry(householdId: string) {
    clearRetry(householdId)
    const n = failures.get(householdId) ?? 0
    if (n >= RETRY_DELAYS.length) return // stop trying on our own; coming back or reconnecting will try again
    failures.set(householdId, n + 1)
    retryTimers.set(householdId, setTimeout(() => { void syncNow(householdId) }, RETRY_DELAYS[n]))
  }

  function syncNow(householdId: string): Promise<SyncResult> {
    active = householdId
    const running = inflight.get(householdId)
    if (running) return running
    clearRetry(householdId)
    const p = run(householdId).finally(() => inflight.delete(householdId))
    inflight.set(householdId, p)
    return p
  }

  async function run(householdId: string): Promise<SyncResult> {
    try {
      return await runRounds(householdId)
    } catch {
      // Anything unexpected (a page that is not JSON, a full disk): say so and try again later, never hang on "Syncing…".
      store.set({ state: 'error', lastError: 'Something unexpected happened while syncing', waiting: await db.outbox.count().catch(() => 0) })
      event('warn', 'sync.exception')
      scheduleRetry(householdId)
      return { ok: false, reason: 'error' }
    }
  }

  async function runRounds(householdId: string): Promise<SyncResult> {
    store.set({ state: 'syncing' })
    let sent = 0
    let pulled = 0
    let blocked = false
    let needFull = false

    for (let round = 0; round < MAX_ROUNDS; round++) {
      const entries = await peekBatch(db, householdId, MAX_OPS_PER_SYNC)
      if (round > 0 && entries.length === 0 && !needFull) break

      const saved = (await db.meta.get(`sync:${householdId}`))?.value as Position | undefined
      const pos: Position = needFull || !saved ? { rev: 0, syncVersion: '' } : saved
      const request: SyncRequest = { householdId, since: pos.rev, syncVersion: pos.syncVersion, ops: entries.map((e) => e.op), build: deps.build }
      needFull = false

      let res: Response
      try {
        res = await deps.fetch('/api/sync', {
          method: 'POST', credentials: 'same-origin',
          headers: { 'content-type': 'application/json', 'x-build': String(deps.build) },
          body: JSON.stringify(request),
        })
      } catch {
        store.set({ state: 'offline', waiting: await db.outbox.count() })
        scheduleRetry(householdId)
        return { ok: false, reason: 'offline' }
      }

      // Only the server's own answers end a login or a membership; a proxy or filter that says 401/403 must not delete data.
      const errorCode = res.status === 401 || res.status === 403 ? ((await res.clone().json().catch(() => null)) as { error?: string } | null)?.error : undefined
      if (res.status === 401 && errorCode === 'unauthenticated') {
        await wipeAll(db)
        store.set({ state: 'signed_out', waiting: 0 })
        event('info', 'sync.signed_out')
        return { ok: false, reason: 'signed_out' }
      }
      if (res.status === 403 && errorCode === 'forbidden') {
        await wipeHousehold(db, householdId)
        await refreshWaiting(householdId)
        store.set({ state: 'synced' })
        event('info', 'sync.removed_from_household')
        deps.onRemoved?.(householdId)
        return { ok: false, reason: 'forbidden' }
      }
      if (!res.ok) {
        const message = `The server answered with status ${res.status}`
        store.set({ state: 'error', lastError: message, waiting: await db.outbox.count() })
        event('warn', 'sync.failed', { status: res.status })
        scheduleRetry(householdId)
        return { ok: false, reason: 'error' }
      }

      const body = (await res.json()) as SyncResponse
      const handled = new Set([...body.applied, ...body.rejected.map((r) => r.id)])
      if (entries.length > 0 && entries.every((e) => !handled.has(e.op.id))) {
        store.set({ state: 'error', lastError: 'The server did not accept or reject the waiting changes', waiting: entries.length })
        event('warn', 'sync.stuck')
        return { ok: false, reason: 'error' }
      }

      await applyResponse(householdId, entries.map((e) => ({ seq: e.seq, id: e.op.id })), body)
      sent += entries.length
      pulled += Object.values(body.rows).reduce((n, rows) => n + (rows?.length ?? 0), 0)
      blocked = body.blocked
      if (body.rejected.length) {
        event('warn', 'sync.rejected', { count: body.rejected.length })
        needFull = !body.blocked // a refused change may have left a row on screen the server never had
      }
    }

    failures.delete(householdId)
    const waiting = await db.outbox.count()
    store.set(blocked
      ? { state: 'update_required', waiting, lastError: null }
      : { state: 'synced', waiting, lastSync: deps.now(), lastError: null })
    return { ok: true, sent, pulled }
  }

  /** One transaction: forget sent changes, store what the server returned, then put waiting changes back on top. */
  async function applyResponse(householdId: string, sent: Array<{ seq: number; id: string }>, body: SyncResponse) {
    const login = (await db.meta.get('login'))?.value as { user?: { id: string } } | undefined
    const userId = login?.user?.id ?? ''
    const done = new Set([...body.applied, ...body.rejected.map((r) => r.id)])
    const notices = body.rejected.map<Notice>((r) => ({ id: r.id, householdId, message: r.message, at: deps.now() }))

    await db.transaction('rw', [db.meta, db.outbox, ...SYNCED_TABLES.map((t) => db[t])], async () => {
      await db.outbox.bulkDelete(sent.filter((s) => done.has(s.id)).map((s) => s.seq))
      if (notices.length) {
        const old = ((await db.meta.get('notices'))?.value as Notice[] | undefined) ?? []
        await db.meta.put({ key: 'notices', value: [...old, ...notices].slice(-50) })
      }

      if (!body.blocked) {
        for (const t of SYNCED_TABLES) {
          if (body.full) await db[t].where('household_id').equals(householdId).delete()
          for (const row of body.rows[t] ?? []) {
            const local = body.full ? undefined : await db[t].get(row.id)
            if (!local || row.rev >= local.rev) await db[t].put(row)
          }
        }
        await db.meta.put({ key: `sync:${householdId}`, value: { rev: body.rev, syncVersion: body.syncVersion } satisfies Position })
        await rebase(householdId, userId)
      }
      // When blocked nothing was received, so the saved position stays where it was.
    })
  }

  /** Waiting changes are applied again over the freshly stored rows, so the screen never shows them undone. */
  async function rebase(householdId: string, userId: string) {
    const waiting = (await db.outbox.where('householdId').equals(householdId).toArray()).sort((a, b) => a.seq - b.seq)
    for (const { op } of waiting) {
      const table = db.table(op.table)
      await table.put(applyOp((await table.get(op.rowId)) as Row | undefined, op, { now: deps.now(), userId, householdId }))
    }
  }

  /** Changes waiting for a household that is not the one on screen must not be stranded. */
  async function syncOthers(current: string) {
    const waiting = (await db.outbox.orderBy('householdId').uniqueKeys()) as string[]
    for (const h of waiting) if (h !== current) void syncNow(h)
  }

  return {
    syncNow,
    status$: store,
    start(getActiveHousehold) {
      this.stop()
      stopTriggers = installTriggers(
        { sync: (h) => { void syncNow(h); void syncOthers(h) }, changed: (h) => { active = h; void refreshWaiting(h) } },
        () => { active = getActiveHousehold() ?? active; return getActiveHousehold() },
      )
    },
    stop() {
      stopTriggers?.()
      stopTriggers = null
      for (const h of [...retryTimers.keys()]) clearRetry(h)
    },
  }
}
