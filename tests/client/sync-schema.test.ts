import { describe, expect, it } from 'vitest'
import { MAX_OPS_PER_SYNC, REJECT_MESSAGES } from '../../src/shared/sync/protocol'
import { categoryPositionId, sourceId, validateOp } from '../../src/shared/sync/schema'

const op = (over: Record<string, unknown> = {}) => ({
  id: 'op-1', v: 1, table: 'places', rowId: 'p-1', kind: 'upsert', fields: { name: 'NTUC' }, ts: 1000, ...over,
})
const reason = (o: unknown) => {
  const r = validateOp(o)
  return r.ok ? 'ok' : r.reason
}

describe('validateOp', () => {
  it('accepts a normal operation', () => {
    expect(validateOp(op())).toEqual({ ok: true, op: op() })
  })

  it('rejects other format versions and a missing version', () => {
    expect(reason(op({ v: 2 }))).toBe('unsupported_version')
    expect(reason(op({ v: undefined }))).toBe('unsupported_version')
  })

  it('rejects unknown tables and fields', () => {
    expect(reason(op({ table: 'users' }))).toBe('unknown_table')
    expect(reason(op({ fields: { name: 'x', household_id: 'h-other' } }))).toBe('unknown_field')
    expect(reason(op({ fields: { rev: 5 } }))).toBe('unknown_field')
  })

  it('rejects wrong types, but allows null only where the field can be empty', () => {
    expect(reason(op({ fields: { name: 5 } }))).toBe('bad_type')
    expect(reason(op({ fields: { name: null } }))).toBe('bad_type')
    expect(reason(op({ fields: { show_at_home: 'yes' } }))).toBe('bad_type')
    expect(reason(op({ fields: { hidden_at: null } }))).toBe('ok')
    expect(reason(op({ fields: { hidden_at: 'x' } }))).toBe('bad_type')
  })

  it('accepts unusual but legal text and refuses very long text', () => {
    expect(reason(op({ fields: { name: 'Crème fraîche 🧀 "large"' } }))).toBe('ok')
    expect(reason(op({ fields: { name: '' } }))).toBe('ok') // emptiness is a screen rule, not a data rule
    expect(reason(op({ fields: { name: 'x'.repeat(5000) } }))).toBe('too_long')
  })

  it('rejects malformed envelopes', () => {
    for (const bad of [null, 'x', 5, [], op({ id: '' }), op({ rowId: 5 }), op({ kind: 'merge' }), op({ ts: 'now' }), op({ ts: Infinity }), op({ fields: 'x' }), op({ id: 'a b' })])
      expect(['ok', undefined]).not.toContain(reason(bad))
  })

  it('lets a delete carry no fields', () => {
    expect(reason(op({ kind: 'delete', fields: {} }))).toBe('ok')
  })
})

describe('sources', () => {
  const src = (over: Record<string, unknown> = {}) =>
    op({ table: 'sources', rowId: sourceId('i1', 'p1', null), fields: { item_id: 'i1', place_id: 'p1', shop_id: '' }, ...over })

  it('builds the same id from the same keys on every phone', () => {
    expect(sourceId('i1', 'p1', null)).toBe('i1|p1|none')
    expect(sourceId('i1', 'p1', '')).toBe('i1|p1|none')
    expect(sourceId('i1', 'p1', 's9')).toBe('i1|p1|s9')
  })

  it('accepts a source whose id matches its keys', () => {
    expect(reason(src())).toBe('ok')
    expect(reason(src({ rowId: sourceId('i1', 'p1', 's9'), fields: { item_id: 'i1', place_id: 'p1', shop_id: 's9' } }))).toBe('ok')
  })

  it('refuses a source whose id does not match its keys', () => {
    expect(reason(src({ rowId: 'something-else' }))).toBe('bad_id')
    expect(reason(src({ fields: { item_id: 'i2', place_id: 'p1', shop_id: '' } }))).toBe('bad_id')
  })

  it('needs all three keys', () => {
    expect(reason(src({ fields: { item_id: 'i1', place_id: 'p1' } }))).toBe('missing_field')
  })

  it('lets an unlink carry only the id', () => {
    expect(reason(src({ kind: 'delete', fields: {} }))).toBe('ok')
  })
})

describe('entries, ticks and category positions', () => {
  const entry = (fields: Record<string, unknown> = {}) =>
    op({ table: 'entries', rowId: 'e1', fields: { item_id: 'i1', place_id: 'p1', shop_id: '', quantity: '2', status: 'to_buy', ...fields } })

  it('accepts a normal entry and tick', () => {
    expect(reason(entry())).toBe('ok')
    expect(reason(op({ table: 'ticks', rowId: 't1', fields: { entry_id: 'e1', user_id: 'u1', ticked_at: 5, unticked_at: null, bought_note: '' } }))).toBe('ok')
  })

  it('only allows the known statuses and clear reasons', () => {
    for (const s of ['to_buy', 'in_basket', 'cleared', 'removed']) expect(reason(entry({ status: s }))).toBe('ok')
    expect(reason(entry({ status: 'done' }))).toBe('bad_type')
    expect(reason(entry({ clear_reason: 'finished' }))).toBe('ok')
    expect(reason(entry({ clear_reason: 'auto' }))).toBe('ok')
    expect(reason(entry({ clear_reason: 'whenever' }))).toBe('bad_type')
  })

  it('builds category position ids from their keys, with a fixed value for no shop', () => {
    expect(categoryPositionId('p1', null, 'c1')).toBe('p1|none|c1')
    expect(categoryPositionId('p1', '', 'c1')).toBe('p1|none|c1')
    expect(categoryPositionId('p1', 's1', 'c1')).toBe('p1|s1|c1')
    const cp = (rowId: string) => op({ table: 'category_positions', rowId, fields: { place_id: 'p1', shop_id: '', category_id: 'c1', position: 'a' } })
    expect(reason(cp('p1|none|c1'))).toBe('ok')
    expect(reason(cp('wrong'))).toBe('bad_id')
  })
})

describe('protocol', () => {
  it('caps a request at 25 operations', () => {
    expect(MAX_OPS_PER_SYNC).toBe(25)
  })
  it('explains every rejection in plain words', () => {
    for (const r of ['unsupported_version', 'unknown_table', 'unknown_field', 'bad_type', 'missing_field', 'bad_id', 'too_long', 'bad_reference', 'unknown_household'] as const)
      expect(REJECT_MESSAGES[r].length).toBeGreaterThan(10)
  })
})
