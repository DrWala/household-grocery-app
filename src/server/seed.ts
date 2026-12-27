/** Sample data for local development. Every name here is invented. Never imported by the Worker. */
const T = 1_700_000_000_000

const HOUSEHOLDS: Array<[id: string, name: string]> = [
  ['h-home', 'Our home'],
  ['h-flat', 'Weekend flat'],
]
const PEOPLE: Array<[id: string, name: string]> = [
  ['u-sam', 'Sam'], ['u-dad', 'Dad'], ['u-mum', 'Mum'], ['u-alex', 'Alex'],
]
const MEMBERSHIPS: Array<[household: string, user: string]> = [
  ['h-home', 'u-sam'], ['h-home', 'u-dad'], ['h-home', 'u-mum'],
  ['h-flat', 'u-sam'], ['h-flat', 'u-alex'],
]

/** Idempotent: running it twice leaves the same rows. */
export async function seedAccounts(db: D1Database): Promise<void> {
  await db.batch([
    ...HOUSEHOLDS.map(([id, name]) =>
      db.prepare('INSERT OR IGNORE INTO households (id, name, rev, sync_version, created_at) VALUES (?, ?, 0, ?, ?)')
        .bind(id, name, `seed-${id}`, T)),
    ...PEOPLE.map(([id, name]) =>
      db.prepare('INSERT OR IGNORE INTO users (id, name, created_at) VALUES (?, ?, ?)').bind(id, name, T)),
    ...MEMBERSHIPS.map(([h, u]) =>
      db.prepare('INSERT OR IGNORE INTO memberships (household_id, user_id, created_at) VALUES (?, ?, ?)').bind(h, u, T)),
  ])
}
