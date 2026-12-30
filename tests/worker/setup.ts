import { applyD1Migrations, env } from 'cloudflare:test'
import { beforeEach } from 'vitest'

await applyD1Migrations(env.DB, env.TEST_MIGRATIONS)

// Storage is shared inside one test file, so every test starts from empty tables.
const TABLES = ['ticks', 'entries', 'category_positions', 'sources', 'items', 'shops', 'categories', 'places', 'memberships', 'invites', 'sessions', 'applied_operations', 'rate_limits', 'logs', 'users', 'households']
beforeEach(async () => {
  await env.DB.batch([
    ...TABLES.map((t) => env.DB.prepare(`DELETE FROM ${t}`)),
    env.DB.prepare('UPDATE app_config SET minimum_build = 0, current_build = 0, clock_offset_ms = 0'),
  ])
})
