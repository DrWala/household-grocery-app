import { newId } from '../shared/ids'
import { generateInviteCode, generateSessionToken, normalizeCode, sha256Hex } from './crypto'
import { refundAttempt, takeAttempt } from './rateLimit'
import { sessionFromInvite } from './sessions'

export const INVITE_LIFETIME_MS = 7 * 24 * 60 * 60 * 1000
export const FAIL_LIMIT = 5
export const FAIL_WINDOW_MS = 15 * 60 * 1000

export type RedeemResult =
  | { ok: true; userId: string; householdIds: string[]; token: string }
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
 * Uses a code. One batch (a single transaction) uses the code, adds the memberships and creates the session,
 * so a failure part-way leaves the code unused. The UPDATE is the gate: only one caller can ever flip `used_at`,
 * and the other statements act only on the row that carries this request's `redeem_id`.
 */
export async function redeemInvite(
  db: D1Database,
  args: { code: string; ipKey: string; now: number; deviceLabel: string; build: number },
): Promise<RedeemResult> {
  const { code, ipKey, now } = args
  // The attempt is counted before anything else so simultaneous attempts cannot all pass; a success is refunded below.
  if (!(await takeAttempt(db, ipKey, FAIL_LIMIT, FAIL_WINDOW_MS, now))) return { ok: false, reason: 'rate_limited' }
  const fail = (reason: 'invalid' | 'used' | 'expired' | 'cancelled'): RedeemResult => ({ ok: false, reason })

  const normalized = normalizeCode(code)
  if (!normalized) return fail('invalid')
  const hash = await sha256Hex(normalized)
  const redeemId = newId()
  const token = generateSessionToken()

  await db.batch([
    db.prepare(
      `UPDATE invites SET used_at = ?1, redeem_id = ?2
       WHERE code_hash = ?3 AND used_at IS NULL AND cancelled_at IS NULL AND expires_at > ?1
         AND user_id IN (SELECT id FROM users WHERE removed_at IS NULL)`,
    ).bind(now, redeemId, hash),
    db.prepare(
      `INSERT OR IGNORE INTO memberships (household_id, user_id, created_at)
       SELECT j.value, i.user_id, ?1 FROM invites i, json_each(i.household_ids) j WHERE i.redeem_id = ?2`,
    ).bind(now, redeemId),
    sessionFromInvite(db, { redeemId, tokenHash: await sha256Hex(token), deviceLabel: args.deviceLabel, build: args.build, now }),
  ])

  const won = await db.prepare('SELECT user_id, household_ids FROM invites WHERE redeem_id = ?').bind(redeemId)
    .first<{ user_id: string; household_ids: string }>()
  if (won) {
    await refundAttempt(db, ipKey, FAIL_WINDOW_MS, now)
    return { ok: true, userId: won.user_id, householdIds: JSON.parse(won.household_ids) as string[], token }
  }

  const inv = await db.prepare(
    'SELECT i.used_at, i.cancelled_at, u.removed_at FROM invites i JOIN users u ON u.id = i.user_id WHERE i.code_hash = ?',
  ).bind(hash).first<{ used_at: number | null; cancelled_at: number | null; removed_at: number | null }>()
  if (!inv || inv.removed_at !== null) return fail('invalid')
  if (inv.cancelled_at !== null) return fail('cancelled')
  if (inv.used_at !== null) return fail('used')
  return fail('expired')
}
