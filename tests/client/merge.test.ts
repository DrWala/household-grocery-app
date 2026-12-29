import { describe, expect, it } from 'vitest'
import { applyOp } from '../../src/shared/sync/merge'
import type { Op, Row } from '../../src/shared/sync/types'

const ctx = { now: 10_000, userId: 'u1', householdId: 'h1' }
const op = (over: Partial<Op> = {}): Op => ({
  id: 'op', v: 1, table: 'places', rowId: 'p1', kind: 'upsert', fields: { name: 'NTUC' }, ts: 1000, ...over,
})

describe('applyOp: creating and editing', () => {
  it('creates a row with defaults for fields not mentioned', () => {
    const r = applyOp(undefined, op(), ctx)
    expect(r).toMatchObject({ id: 'p1', household_id: 'h1', name: 'NTUC', position: '', show_at_home: false, hidden_at: null, deleted_at: null, updated_by: 'u1' })
    expect(r.ft).toEqual({ name: 1000 })
  })

  it('applies only the fields in the operation', () => {
    const a = applyOp(undefined, op({ fields: { name: 'NTUC', position: 'a' } }), ctx)
    const b = applyOp(a, op({ id: 'op2', ts: 2000, fields: { name: 'FairPrice' } }), ctx)
    expect(b).toMatchObject({ name: 'FairPrice', position: 'a' })
    expect(b.ft).toEqual({ name: 2000, position: 1000 })
  })

  it('does not mutate the row it was given', () => {
    const a = applyOp(undefined, op(), ctx)
    const snapshot = JSON.stringify(a)
    applyOp(a, op({ ts: 2000, fields: { name: 'Changed' } }), ctx)
    expect(JSON.stringify(a)).toBe(snapshot)
  })
})

describe('applyOp: latest edit wins, per field', () => {
  const early = op({ id: 'e', ts: 1000, fields: { name: 'Early' } })
  const late = op({ id: 'l', ts: 2000, fields: { name: 'Late' } })

  it('gives the later edit the field in either arrival order', () => {
    const forward = applyOp(applyOp(undefined, early, ctx), late, ctx)
    const backward = applyOp(applyOp(undefined, late, ctx), early, ctx)
    expect(forward.name).toBe('Late')
    expect(backward.name).toBe('Late')
    expect(backward.ft.name).toBe(2000)
  })

  it('keeps both edits when two people change different fields', () => {
    const a = applyOp(undefined, op({ ts: 1000, fields: { name: 'A' } }), ctx)
    const b = applyOp(a, op({ id: 'o2', ts: 900, fields: { position: 'z' } }), ctx)
    expect(b).toMatchObject({ name: 'A', position: 'z' })
  })

  it('lets a later operation win a tie (the one applied last)', () => {
    const a = applyOp(undefined, op({ ts: 1000, fields: { name: 'First' } }), ctx)
    expect(applyOp(a, op({ id: 'o2', ts: 1000, fields: { name: 'Second' } }), ctx).name).toBe('Second')
  })

  it('cannot be beaten by a clock set in the future', () => {
    const future = op({ id: 'f', ts: ctx.now + 3_600_000, fields: { name: 'FromTheFuture' } })
    const a = applyOp(undefined, future, ctx)
    expect(a.ft.name).toBe(ctx.now) // clamped to the server's clock
    const realEditLater = op({ id: 'r', ts: ctx.now + 5, fields: { name: 'RealEdit' } })
    expect(applyOp(a, realEditLater, { ...ctx, now: ctx.now + 5 }).name).toBe('RealEdit')
  })
})

describe('applyOp: applying twice', () => {
  it('gives an identical row', () => {
    const once = applyOp(undefined, op(), ctx)
    const twice = applyOp(once, op(), ctx)
    expect(twice).toEqual(once)
  })
})

describe('applyOp: deleting', () => {
  const link = (over: Partial<Op> = {}): Op => ({
    id: 'l', v: 1, table: 'sources', rowId: 'i1|p1|none', kind: 'upsert', ts: 1000,
    fields: { item_id: 'i1', place_id: 'p1', shop_id: '' }, ...over,
  })

  it('marks a row deleted with the same latest-wins rule', () => {
    const a = applyOp(undefined, link(), ctx)
    const gone = applyOp(a, link({ id: 'd', kind: 'delete', fields: {}, ts: 2000 }), ctx)
    expect(gone.deleted_at).toBe(2000)
    const staleDelete = applyOp(a, link({ id: 'd2', kind: 'delete', fields: {}, ts: 500 }), ctx)
    expect(staleDelete.deleted_at).toBeNull()
  })

  it('lets a later link bring an unlinked source back, and an older one not', () => {
    const gone = applyOp(applyOp(undefined, link(), ctx), link({ id: 'd', kind: 'delete', fields: {}, ts: 2000 }), ctx)
    expect(applyOp(gone, link({ id: 'again', ts: 3000 }), ctx).deleted_at).toBeNull()
    expect(applyOp(gone, link({ id: 'old', ts: 1500 }), ctx).deleted_at).toBe(2000)
  })

  it('does not bring back other deleted rows just because someone edited them', () => {
    const cat = (over: Partial<Op>): Op => ({ id: 'c', v: 1, table: 'categories', rowId: 'c1', kind: 'upsert', fields: { name: 'Dairy' }, ts: 1000, ...over })
    const gone = applyOp(applyOp(undefined, cat({}), ctx), cat({ id: 'd', kind: 'delete', fields: {}, ts: 2000 }), ctx)
    const edited = applyOp(gone, cat({ id: 'e', ts: 3000, fields: { name: 'Dairy and eggs' } }), ctx) as Row
    expect(edited.name).toBe('Dairy and eggs')
    expect(edited.deleted_at).toBe(2000)
  })
})
