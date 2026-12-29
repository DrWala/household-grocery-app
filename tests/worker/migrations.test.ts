import { env } from 'cloudflare:test'
import { describe, expect, it } from 'vitest'
import { seedAccounts } from '../../src/server/seed'

const names = async (type: string) => {
  const { results } = await env.DB.prepare('SELECT name FROM sqlite_master WHERE type = ? AND name NOT LIKE ? ORDER BY name')
    .bind(type, 'sqlite_%').all<{ name: string }>()
  return results.map((r) => r.name)
}

describe('accounts migration', () => {
  it('creates every account table from the spec', async () => {
    const tables = await names('table')
    for (const t of ['users', 'households', 'memberships', 'invites', 'sessions', 'applied_operations', 'rate_limits', 'app_config', 'logs'])
      expect(tables).toContain(t)
  })

  it('has the indexes that sync and auth lookups rely on', async () => {
    const idx = await names('index')
    expect(idx).toEqual(expect.arrayContaining(['memberships_user', 'sessions_user', 'invites_user', 'logs_created']))
    const { results } = await env.DB.prepare("PRAGMA index_list('invites')").all<{ name: string; unique: number }>()
    expect(results.some((i) => i.unique === 1)).toBe(true)
  })

  it('starts with one app_config row and no clock offset', async () => {
    const row = await env.DB.prepare('SELECT minimum_build, current_build, clock_offset_ms FROM app_config').first()
    expect(row).toEqual({ minimum_build: 0, current_build: 0, clock_offset_ms: 0 })
  })
})

describe('synced tables migration', () => {
  const SYNCED: Record<string, string[]> = {
    places: ['name', 'position', 'show_at_home', 'hidden_at'],
    shops: ['place_id', 'name', 'note', 'position', 'hidden_at'],
    categories: ['name'],
    items: ['name', 'category_id', 'note', 'at_home', 'at_home_updated_at', 'hidden_at'],
    sources: ['item_id', 'place_id', 'shop_id', 'position'],
  }
  const COMMON = ['id', 'household_id', 'rev', 'updated_at', 'updated_by', 'deleted_at', 'ft']

  it.each(Object.entries(SYNCED))('%s has the common sync columns and its own fields', async (table, own) => {
    const { results } = await env.DB.prepare(`PRAGMA table_info(${table})`).all<{ name: string }>()
    const cols = results.map((c) => c.name)
    for (const c of [...COMMON, ...own]) expect(cols, `${table}.${c}`).toContain(c)
  })

  it.each(Object.keys(SYNCED))('%s is indexed on (household_id, rev)', async (table) => {
    const { results: list } = await env.DB.prepare(`PRAGMA index_list(${table})`).all<{ name: string }>()
    const found = await Promise.all(list.map(async (i) =>
      (await env.DB.prepare(`PRAGMA index_info(${i.name})`).all<{ name: string }>()).results.map((c) => c.name).join(',')))
    expect(found).toContain('household_id,rev')
  })

  it('stops the same item being linked to the same place and shop twice', async () => {
    await seedAccounts(env.DB)
    const ins = () => env.DB.prepare(
      "INSERT INTO sources (id, household_id, item_id, place_id, shop_id, position, rev, updated_at, updated_by) VALUES (?, 'h-home', 'i1', 'p1', '', 'a', 1, 0, 'u-sam')",
    )
    await ins().bind('x').run()
    await expect(ins().bind('y').run()).rejects.toThrow(/UNIQUE/)
  })
})

describe('seedAccounts', () => {
  it('creates two households with invented people and the right memberships', async () => {
    await seedAccounts(env.DB)
    const h = await env.DB.prepare('SELECT COUNT(*) AS n FROM households').first<{ n: number }>()
    expect(h!.n).toBe(2)
    const per = await env.DB.prepare(
      'SELECT u.name AS name, COUNT(*) AS n FROM memberships m JOIN users u ON u.id = m.user_id GROUP BY u.id ORDER BY u.name',
    ).all<{ name: string; n: number }>()
    expect(per.results.length).toBe(4)
    expect(per.results.find((p) => p.name === 'Sam')!.n).toBe(2)
  })

  it('can be run twice without duplicating rows', async () => {
    await seedAccounts(env.DB)
    await seedAccounts(env.DB)
    const u = await env.DB.prepare('SELECT COUNT(*) AS n FROM users').first<{ n: number }>()
    expect(u!.n).toBe(4)
  })
})

describe('entries, ticks and category positions migration', () => {
  const NEW: Record<string, string[]> = {
    entries: ['item_id', 'place_id', 'shop_id', 'quantity', 'note', 'status', 'added_by', 'cleared_at', 'cleared_by', 'clear_reason'],
    ticks: ['entry_id', 'user_id', 'bought_note', 'ticked_at', 'unticked_at'],
    category_positions: ['place_id', 'shop_id', 'category_id', 'position'],
  }
  const COMMON = ['id', 'household_id', 'rev', 'updated_at', 'updated_by', 'deleted_at', 'ft']

  it.each(Object.entries(NEW))('%s has its columns, the common sync columns and a (household_id, rev) index', async (table, own) => {
    const cols = (await env.DB.prepare(`PRAGMA table_info(${table})`).all<{ name: string }>()).results.map((c) => c.name)
    for (const c of [...COMMON, ...own]) expect(cols, `${table}.${c}`).toContain(c)
    const idx = (await env.DB.prepare(`PRAGMA index_list(${table})`).all<{ name: string }>()).results
    const found = await Promise.all(idx.map(async (i) => (await env.DB.prepare(`PRAGMA index_info(${i.name})`).all<{ name: string }>()).results.map((c) => c.name).join(',')))
    expect(found).toContain('household_id,rev')
  })

  it('has the extra indexes the 7-day clear and tick lookups use', async () => {
    const has = async (table: string, cols: string) => {
      const idx = (await env.DB.prepare(`PRAGMA index_list(${table})`).all<{ name: string }>()).results
      const found = await Promise.all(idx.map(async (i) => (await env.DB.prepare(`PRAGMA index_info(${i.name})`).all<{ name: string }>()).results.map((c) => c.name).join(',')))
      return found.includes(cols)
    }
    expect(await has('entries', 'household_id,status')).toBe(true)
    expect(await has('ticks', 'household_id,entry_id')).toBe(true)
  })

  it('remembers when a household was last auto-cleared', async () => {
    const cols = (await env.DB.prepare('PRAGMA table_info(households)').all<{ name: string }>()).results.map((c) => c.name)
    expect(cols).toContain('last_autoclear_at')
  })
})
