import { newId } from '../shared/ids'
import { generateInviteCode, normalizeCode, sha256Hex } from './crypto'
import { checkRate, recordFailure } from './rateLimit'

export const INVITE_LIFETIME_MS = 7 * 24 * 60 * 60 * 1000
export const FAIL_LIMIT = 5
export const FAIL_WINDOW_MS = 15 * 60 * 1000

export type RedeemResult =
  | { ok: true; userId: string; householdIds: string[] }
  | { ok: false; reason: 'invalid' | 'used' | 'expired' | 'cancelled' | 'rate_limited' }

export async function createInvite(
  db: D1Database,
  args: { userId: string; householdIds: string[]; now: number },
): Promise<{ id: string; code: string; expiresAt: number }> {
  const { userId, householdIds, now } = args
  for (const h of householdIds) {
    if (!(await db.prepare('SELECT 1 FROM households WHERE id = ?').bind(h).first())) throw new Error(`Unknown household ${h}`)
  }
  const code = generateInviteCode()
  const id = newId()
  const expiresAt = now + INVITE_LIFETIME_MS
  await db.prepare('INSERT INTO invites (id, code_hash, user_id, household_ids, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(id, await sha256Hex(normalizeCode(code)!), userId, JSON.stringify(householdIds), now, expiresAt).run()
  return { id, code, expiresAt }
}

export async function cancelInvite(db: D1Database, id: string, now: number): Promise<void> {
  await db.prepare('UPDATE invites SET cancelled_at = ? WHERE id = ? AND used_at IS NULL AND cancelled_at IS NULL').bind(now, id).run()
}

/**
 * Uses a code. The single UPDATE is the gate: only one caller can ever flip `used_at`.
 * Returns memberships granted; the caller creates the session.
 */
export async function redeemInvite(
  db: D1Database,
  args: { code: string; ipKey: string; now: number },
): Promise<RedeemResult> {
  const { code, ipKey, now } = args
  if (!(await checkRate(db, ipKey, FAIL_LIMIT, FAIL_WINDOW_MS, now))) return { ok: false, reason: 'rate_limited' }
  const fail = async (reason: 'invalid' | 'used' | 'expired' | 'cancelled'): Promise<RedeemResult> => {
    await recordFailure(db, ipKey, FAIL_WINDOW_MS, now)
    return { ok: false, reason }
  }

  const normalized = normalizeCode(code)
  if (!normalized) return fail('invalid')
  const hash = await sha256Hex(normalized)

  const won = await db.prepare(
    `UPDATE invites SET used_at = ?1
     WHERE code_hash = ?2 AND used_at IS NULL AND cancelled_at IS NULL AND expires_at > ?1
       AND user_id IN (SELECT id FROM users WHERE removed_at IS NULL)
     RETURNING user_id, household_ids`,
  ).bind(now, hash).first<{ user_id: string; household_ids: string }>()

  if (won) {
    const householdIds = JSON.parse(won.household_ids) as string[]
    await db.batch(householdIds.map((h) =>
      db.prepare('INSERT OR IGNORE INTO memberships (household_id, user_id, created_at) VALUES (?, ?, ?)').bind(h, won.user_id, now)))
    return { ok: true, userId: won.user_id, householdIds }
  }

  const inv = await db.prepare(
    'SELECT i.used_at, i.cancelled_at, i.expires_at, u.removed_at FROM invites i JOIN users u ON u.id = i.user_id WHERE i.code_hash = ?',
  ).bind(hash).first<{ used_at: number | null; cancelled_at: number | null; expires_at: number; removed_at: number | null }>()
  if (!inv || inv.removed_at !== null) return fail('invalid')
  if (inv.cancelled_at !== null) return fail('cancelled')
  if (inv.used_at !== null) return fail('used')
  return fail('expired')
}
