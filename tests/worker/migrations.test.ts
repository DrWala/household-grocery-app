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
