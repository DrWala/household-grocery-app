import { newId } from '../../shared/ids'
import { applyOp } from '../../shared/sync/merge'
import { REJECT_MESSAGES, type Rejection } from '../../shared/sync/protocol'
import { TABLE_SPECS, validateOp } from '../../shared/sync/schema'
import type { Op, RejectReason, Row, SyncedTable } from '../../shared/sync/types'
import { columnsOf, rowFromDb, valuesOf } from './rows'

export class SyncBusy extends Error {
  constructor() { super('The household was changed by someone else too many times in a row.') }
}

type Args = { householdId: string; userId: string; ops: unknown[]; now: number }
export type ApplyResult = { applied: string[]; rejected: Rejection[]; changed: boolean }

const key = (table: SyncedTable, id: string) => `${table}:${id}`
const reject = (id: string, reason: RejectReason): Rejection => ({ id, reason, message: REJECT_MESSAGES[reason] })

/**
 * Applies a batch of operations to one household.
 *
 * Retrying is safe: operations already applied are skipped. All writes (rows, applied ids and the household's rev)
 * go in one D1 batch. Its first statement raises rev only if nobody else did meanwhile and stamps this request's
 * batch id; every later statement is conditional on that stamp, so a request that lost the race writes nothing and
 * is retried from fresh data.
 */
export async function applyOps(db: D1Database, args: Args): Promise<ApplyResult> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const result = await tryApply(db, args)
    if (result) return result
  }
  throw new SyncBusy()
}

async function tryApply(db: D1Database, { householdId, userId, ops, now }: Args): Promise<ApplyResult | null> {
  const household = await db.prepare('SELECT rev FROM households WHERE id = ?').bind(householdId).first<{ rev: number }>()
  if (!household) throw new Error('Unknown household')
  if (ops.length === 0) return { applied: [], rejected: [], changed: false }

  const ctx = { now, userId, householdId }
  const rejected: Rejection[] = []
  const valid: Op[] = []
  for (const raw of ops) {
    const v = validateOp(raw)
    const id = typeof (raw as { id?: unknown })?.id === 'string' ? (raw as { id: string }).id : ''
    if (!v.ok) { rejected.push(reject(id, v.reason)); continue }
    if (v.op.table === 'sources' && v.op.rowId.split('|').length !== 3) { rejected.push(reject(id, 'bad_id')); continue }
    valid.push(v.op)
  }

  const seen = await appliedAlready(db, householdId, valid.map((o) => o.id))
  const rows = await loadRows(db, valid.filter((o) => !seen.has(o.id)))

  const applied: string[] = []
  const newlyApplied: string[] = []
  const dirty = new Set<string>()

  for (const op of valid) {
    if (seen.has(op.id)) { applied.push(op.id); continue }
    const k = key(op.table, op.rowId)
    const existing = rows.get(k) ?? undefined
    if (existing && existing.household_id !== householdId) { rejected.push(reject(op.id, 'bad_reference')); continue }

    // Nobody ticks in someone else's name.
    if (op.table === 'ticks' && op.kind === 'upsert' && 'user_id' in op.fields && op.fields.user_id !== userId) { rejected.push(reject(op.id, 'bad_reference')); continue }

    if (op.kind === 'upsert') {
      const spec = TABLE_SPECS[op.table]
      if (!existing && spec.required.some((f) => !(f in op.fields))) { rejected.push(reject(op.id, 'missing_field')); continue }
      const badRef = Object.entries(spec.refs).some(([field, target]) => {
        const value = op.fields[field]
        if (typeof value !== 'string' || value === '') return false
        const t = rows.get(key(target, value))
        return !t || t.household_id !== householdId || t.deleted_at !== null
      })
      if (badRef) { rejected.push(reject(op.id, 'bad_reference')); continue }
      if (op.table === 'entries' && ('shop_id' in op.fields || 'place_id' in op.fields)) {
        const shopId = (op.fields.shop_id ?? existing?.shop_id) as unknown
        const placeId = (op.fields.place_id ?? existing?.place_id) as unknown
        if (typeof shopId === 'string' && shopId !== '') {
          const shop = rows.get(key('shops', shopId)) ?? await db.prepare('SELECT * FROM shops WHERE id = ?').bind(shopId).first<Record<string, unknown>>().then((r) => (r ? rowFromDb('shops', r) : null))
          if (shop && shop.place_id !== placeId) { rejected.push(reject(op.id, 'bad_reference')); continue }
        }
      }
    }

    const base = existing ?? (op.kind === 'delete' && op.table === 'sources' ? sourceTombstone(op, ctx) : undefined)
    const next = applyOp(base, existing ? op : clampTickTime(op, now), ctx)
    if (!existing || JSON.stringify(next) !== JSON.stringify(existing)) { rows.set(k, next); dirty.add(k) }
    applied.push(op.id)
    newlyApplied.push(op.id)
  }

  const record = (condition: string, bindCondition: unknown[]) =>
    newlyApplied.map((id) =>
      db.prepare(`INSERT OR IGNORE INTO applied_operations (id, household_id, applied_at) SELECT ?, ?, ? ${condition}`)
        .bind(id, householdId, now, ...bindCondition))

  if (dirty.size === 0) {
    if (newlyApplied.length) await db.batch(record('', []))
    return { applied, rejected, changed: false }
  }

  const newRev = household.rev + 1
  const batchId = newId()
  const guard = 'WHERE (SELECT batch_id FROM households WHERE id = ?) = ?'
  const guardBinds = [householdId, batchId]
  const statements = [
    db.prepare('UPDATE households SET rev = ?, batch_id = ? WHERE id = ? AND rev = ?').bind(newRev, batchId, householdId, household.rev),
  ]
  for (const k of dirty) {
    const row = { ...rows.get(k)!, rev: newRev }
    statements.push(guardedUpsert(db, k.slice(0, k.indexOf(':')) as SyncedTable, row, guard, guardBinds))
  }
  statements.push(...record(guard, guardBinds))

  const results = await db.batch(statements)
  if (results[0].meta.changes !== 1) return null // someone else got there first: start again from fresh data
  return { applied, rejected, changed: true }
}

async function appliedAlready(db: D1Database, householdId: string, ids: string[]): Promise<Set<string>> {
  if (!ids.length) return new Set()
  const { results } = await db
    .prepare(`SELECT id FROM applied_operations WHERE household_id = ? AND id IN (${ids.map(() => '?').join(',')})`)
    .bind(householdId, ...ids).all<{ id: string }>()
  return new Set(results.map((r) => r.id))
}

/** Loads every row the operations touch or point at, by id, whichever household owns it. */
/** A tick's time comes from the phone, whose clock may be wrong. Kept between a day ago and now, so 7-day auto-clear is counted from about when the server heard of it. */
function clampTickTime(op: Op, now: number): Op {
  const t = op.fields.ticked_at
  if (op.table !== 'ticks' || typeof t !== 'number') return op
  return { ...op, fields: { ...op.fields, ticked_at: Math.min(now, Math.max(now - 24 * 60 * 60 * 1000, t)) } }
}

async function loadRows(db: D1Database, ops: Op[]): Promise<Map<string, Row | null>> {
  const wanted = new Map<SyncedTable, Set<string>>()
  const want = (t: SyncedTable, id: string) => { if (!wanted.has(t)) wanted.set(t, new Set()); wanted.get(t)!.add(id) }
  for (const op of ops) {
    want(op.table, op.rowId)
    for (const [field, target] of Object.entries(TABLE_SPECS[op.table].refs)) {
      const v = op.fields[field]
      if (typeof v === 'string' && v !== '') want(target, v)
    }
  }
  const rows = new Map<string, Row | null>()
  await Promise.all([...wanted].map(async ([table, ids]) => {
    const list = [...ids]
    const { results } = await db.prepare(`SELECT * FROM ${table} WHERE id IN (${list.map(() => '?').join(',')})`).bind(...list).all<Record<string, unknown>>()
    for (const id of list) rows.set(key(table, id), null)
    for (const r of results) rows.set(key(table, r.id as string), rowFromDb(table, r))
  }))
  return rows
}

/** Unlinking a source we have not seen still leaves a tombstone, so a late older link cannot bring it back. */
function sourceTombstone(op: Op, ctx: { now: number; userId: string; householdId: string }): Row {
  const [item_id, place_id, shop] = op.rowId.split('|')
  return applyOp(undefined, { ...op, kind: 'upsert', ts: 0, fields: { item_id, place_id, shop_id: shop === 'none' ? '' : shop } }, ctx)
}

/** An insert-or-update of one row that only happens while this request's batch stamp is on the household. */
export function guardedUpsert(db: D1Database, table: SyncedTable, row: Row, guard: string, guardBinds: unknown[]): D1PreparedStatement {
  const cols = columnsOf(table)
  const sets = cols.filter((c) => c !== 'id').map((c) => `${c} = excluded.${c}`).join(', ')
  return db.prepare(
    `INSERT INTO ${table} (${cols.join(', ')}) SELECT ${cols.map(() => '?').join(', ')} ${guard} ` +
    `ON CONFLICT(id) DO UPDATE SET ${sets} WHERE ${table}.household_id = excluded.household_id`,
  ).bind(...valuesOf(table, row), ...guardBinds)
}

export const BATCH_GUARD = 'WHERE (SELECT batch_id FROM households WHERE id = ?) = ?'
