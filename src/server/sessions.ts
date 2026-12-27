import { newId } from '../shared/ids'
import { generateSessionToken, sha256Hex } from './crypto'

export const SESSION_LIFETIME_MS = 365 * 24 * 60 * 60 * 1000
/** Sessions are renewed on use, but at most this often, to keep D1 writes low. */
export const RENEW_AFTER_MS = 60 * 60 * 1000

export async function createSession(
  db: D1Database,
  args: { userId: string; deviceLabel: string; build: number; now: number },
): Promise<string> {
  const token = generateSessionToken()
  await db.prepare(
    'INSERT INTO sessions (id, token_hash, user_id, device_label, build_number, created_at, last_seen_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
  ).bind(newId(), await sha256Hex(token), args.userId, args.deviceLabel, args.build, args.now, args.now, args.now + SESSION_LIFETIME_MS).run()
  return token
}

/** The session row for a code being redeemed. Runs in the same batch as the code's use, so they succeed or fail together. */
export function sessionFromInvite(
  db: D1Database,
  args: { redeemId: string; tokenHash: string; deviceLabel: string; build: number; now: number },
): D1PreparedStatement {
  return db.prepare(
    `INSERT INTO sessions (id, token_hash, user_id, device_label, build_number, created_at, last_seen_at, expires_at)
     SELECT ?, ?, i.user_id, ?, ?, ?, ?, ? FROM invites i WHERE i.redeem_id = ?`,
  ).bind(newId(), args.tokenHash, args.deviceLabel, args.build, args.now, args.now, args.now + SESSION_LIFETIME_MS, args.redeemId)
}

/** Returns who the token belongs to, or null if it is unknown, revoked, expired or belongs to a removed person. */
export async function authenticate(
  db: D1Database,
  token: string,
  now: number,
): Promise<{ userId: string; sessionId: string; renewed: boolean } | null> {
  const row = await db.prepare(
    `SELECT s.id, s.user_id, s.last_seen_at FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = ? AND s.revoked_at IS NULL AND s.expires_at > ? AND u.removed_at IS NULL`,
  ).bind(await sha256Hex(token), now).first<{ id: string; user_id: string; last_seen_at: number }>()
  if (!row) return null
  const renewed = now - row.last_seen_at >= RENEW_AFTER_MS
  if (renewed) {
    await db.prepare('UPDATE sessions SET last_seen_at = ?, expires_at = ? WHERE id = ?')
      .bind(now, now + SESSION_LIFETIME_MS, row.id).run()
  }
  return { userId: row.user_id, sessionId: row.id, renewed }
}

export async function revokeSession(db: D1Database, sessionId: string, now: number): Promise<void> {
  await db.prepare('UPDATE sessions SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL').bind(now, sessionId).run()
}

export async function revokeSessions(db: D1Database, userId: string, now: number): Promise<void> {
  await db.prepare('UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL').bind(now, userId).run()
}
