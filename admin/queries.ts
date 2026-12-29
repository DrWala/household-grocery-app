export type HouseholdRow = { id: string; name: string; members: number }
export type PersonRow = { id: string; name: string; removedAt: number | null; households: Array<{ id: string; name: string }> }
export type InviteRow = {
  id: string; person: string; households: string[]; createdAt: number; expiresAt: number
  status: 'pending' | 'used' | 'expired' | 'cancelled'
}

export async function listHouseholds(db: D1Database): Promise<HouseholdRow[]> {
  const { results } = await db.prepare(
    `SELECT h.id, h.name, (SELECT COUNT(*) FROM memberships m WHERE m.household_id = h.id) AS members FROM households h ORDER BY h.name`,
  ).all<HouseholdRow>()
  return results
}

export async function listPeople(db: D1Database): Promise<PersonRow[]> {
  const people = (await db.prepare('SELECT id, name, removed_at AS removedAt FROM users ORDER BY name').all<{ id: string; name: string; removedAt: number | null }>()).results
  const mem = (await db.prepare('SELECT m.user_id AS userId, h.id, h.name FROM memberships m JOIN households h ON h.id = m.household_id ORDER BY h.name').all<{ userId: string; id: string; name: string }>()).results
  return people.map((p) => ({ ...p, households: mem.filter((m) => m.userId === p.id).map(({ id, name }) => ({ id, name })) }))
}

export async function listInvites(db: D1Database, now: number): Promise<InviteRow[]> {
  const { results } = await db.prepare(
    `SELECT i.id, u.name AS person, i.household_ids AS hids, i.created_at AS createdAt, i.expires_at AS expiresAt, i.used_at AS usedAt, i.cancelled_at AS cancelledAt
     FROM invites i JOIN users u ON u.id = i.user_id ORDER BY i.created_at DESC`,
  ).all<{ id: string; person: string; hids: string; createdAt: number; expiresAt: number; usedAt: number | null; cancelledAt: number | null }>()
  const names = new Map((await db.prepare('SELECT id, name FROM households').all<{ id: string; name: string }>()).results.map((h) => [h.id, h.name]))
  return results.map((r) => ({
    id: r.id, person: r.person, createdAt: r.createdAt, expiresAt: r.expiresAt,
    households: (JSON.parse(r.hids) as string[]).map((h) => names.get(h) ?? h),
    status: r.cancelledAt !== null ? 'cancelled' : r.usedAt !== null ? 'used' : r.expiresAt <= now ? 'expired' : 'pending',
  }))
}

export type LogRow = { id: string; person: string | null; device: string | null; build: number | null; level: string; event: string; details: string | null; createdAt: number }

/** The newest 200 log rows, optionally for one person or one build. */
export async function listLogs(db: D1Database, filter: { person?: string; build?: number }): Promise<LogRow[]> {
  const { results } = await db.prepare(
    `SELECT l.id, u.name AS person, s.device_label AS device, l.build_number AS build, l.level, l.event, l.details, l.created_at AS createdAt
       FROM logs l LEFT JOIN users u ON u.id = l.user_id LEFT JOIN sessions s ON s.id = l.session_id
      WHERE (?1 IS NULL OR l.user_id = ?1) AND (?2 IS NULL OR l.build_number = ?2)
      ORDER BY l.created_at DESC, l.id LIMIT 200`,
  ).bind(filter.person ?? null, filter.build ?? null).all<LogRow>()
  return results
}
