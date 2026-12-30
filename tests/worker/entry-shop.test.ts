import { env } from 'cloudflare:test'
import { describe, expect, it } from 'vitest'
import { applyOps } from '../../src/server/sync/apply'
import { seedAccounts } from '../../src/server/seed'
import type { Op } from '../../src/shared/sync/types'
import { T0 } from './fixtures'

let n = 0
const op = (table: Op['table'], rowId: string, fields: Op['fields']): Op => ({ id: `eop-${++n}`, v: 1, table, rowId, kind: 'upsert', fields, ts: T0 })
const apply = (ops: Op[]) => applyOps(env.DB, { householdId: 'h-home', userId: 'u-sam', ops, now: T0 })

describe('an entry\'s shop must belong to its place', () => {
  async function setup() {
    await seedAccounts(env.DB)
    await apply([op('places', 'p1', { name: 'Singapore' }), op('places', 'p2', { name: 'Malaysia' }), op('items', 'i1', { name: 'Rice' }),
      op('shops', 's1', { place_id: 'p1', name: 'NTUC', note: '' }), op('shops', 's2', { place_id: 'p2', name: 'Lotus', note: '' })])
  }
  const entry = (shop: string, place = 'p1') => op('entries', 'e1', { item_id: 'i1', place_id: place, shop_id: shop, quantity: '', status: 'to_buy', added_by: 'u-sam' })

  it('accepts a shop of the same place and no shop at all', async () => {
    await setup()
    expect((await apply([entry('s1')])).rejected).toEqual([])
    expect((await apply([op('entries', 'e2', { item_id: 'i1', place_id: 'p1', shop_id: '', quantity: '', status: 'to_buy', added_by: 'u-sam' })])).rejected).toEqual([])
  })
  it('refuses a shop of another place when the entry is made', async () => {
    await setup()
    expect((await apply([entry('s2')])).rejected.map((r) => r.reason)).toEqual(['bad_reference'])
  })
  it('refuses moving an existing entry to a shop of another place', async () => {
    await setup()
    await apply([entry('s1')])
    expect((await apply([op('entries', 'e1', { shop_id: 's2' })])).rejected.map((r) => r.reason)).toEqual(['bad_reference'])
  })
})
