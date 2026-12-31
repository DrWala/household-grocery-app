import { newId } from '../shared/ids'
import { createInvite } from './invites'
import { revokeSessions } from './sessions'

/** Owner-side account operations. Used by the local admin tool; the deployed Worker does not import this file. */

export async function createHousehold(db: D1Database, name: string, now: number): Promise<{ id: string }> {
  const id = newId()
  await db.prepare('INSERT INTO households (id, name, rev, sync_version, created_at) VALUES (?, ?, 0, ?, ?)')
    .bind(id, name, newId(), now).run()
  return { id }
}

export async function renameHousehold(db: D1Database, id: string, name: string): Promise<void> {
  await db.prepare('UPDATE households SET name = ? WHERE id = ?').bind(name, id).run()
}

/**
 * Permanently removes a household and everything in it. Only when nobody belongs to it. Unused invites that named it are
 * cancelled, so nobody can join a household that is gone. Phones that still hold its data drop it when they next connect.
 */
export async function deleteHousehold(db: D1Database, id: string, now: number): Promise<void> {
  const members = await db.prepare('SELECT COUNT(*) AS n FROM memberships WHERE household_id = ?').bind(id).first<{ n: number }>()
  if (members!.n > 0) throw new Error('This household still has people. Remove them from it first.')
  const own = ['ticks', 'entries', 'category_positions', 'sources', 'items', 'categories', 'shops', 'places', 'applied_operations']
  await db.batch([
    // An unused invite naming only this household is cancelled; one naming others too just loses this one.
    db.prepare(
      `UPDATE invites SET cancelled_at = ? WHERE used_at IS NULL AND cancelled_at IS NULL
         AND EXISTS (SELECT 1 FROM json_each(invites.household_ids) WHERE value = ?)
         AND NOT EXISTS (SELECT 1 FROM json_each(invites.household_ids) WHERE value <> ?)`,
    ).bind(now, id, id),
    db.prepare(
      `UPDATE invites SET household_ids = (SELECT json_group_array(value) FROM json_each(invites.household_ids) WHERE value <> ?)
         WHERE used_at IS NULL AND cancelled_at IS NULL
         AND EXISTS (SELECT 1 FROM json_each(invites.household_ids) WHERE value = ?)`,
    ).bind(id, id),
    ...own.map((t) => db.prepare(`DELETE FROM ${t} WHERE household_id = ?`).bind(id)),
    db.prepare('DELETE FROM households WHERE id = ?').bind(id),
  ])
}

/** Creates the person and a single-use invite. Memberships take effect when the code is used. */
export async function createPerson(
  db: D1Database,
  args: { name: string; householdIds: string[]; now: number },
): Promise<{ userId: string; invite: { id: string; code: string; expiresAt: number } }> {
  for (const h of args.householdIds) {
    if (!(await db.prepare('SELECT 1 FROM households WHERE id = ?').bind(h).first())) throw new Error(`Unknown household ${h}`)
  }
  const userId = newId()
  await db.prepare('INSERT INTO users (id, name, created_at) VALUES (?, ?, ?)').bind(userId, args.name, args.now).run()
  const invite = await createInvite(db, { userId, householdIds: args.householdIds, now: args.now })
  return { userId, invite }
}

export async function addToHousehold(db: D1Database, userId: string, householdId: string, now: number): Promise<void> {
  await db.prepare('INSERT OR IGNORE INTO memberships (household_id, user_id, created_at) VALUES (?, ?, ?)')
    .bind(householdId, userId, now).run()
}

export async function removeFromHousehold(db: D1Database, userId: string, householdId: string, now: number): Promise<void> {
  await db.batch([
    db.prepare('DELETE FROM memberships WHERE household_id = ? AND user_id = ?').bind(householdId, userId),
    // A code issued earlier must not be able to put them back.
    db.prepare(
      `UPDATE invites SET cancelled_at = ?
       WHERE user_id = ? AND used_at IS NULL AND cancelled_at IS NULL
         AND EXISTS (SELECT 1 FROM json_each(invites.household_ids) WHERE value = ?)`,
    ).bind(now, userId, householdId),
  ])
  const left = await db.prepare('SELECT COUNT(*) AS n FROM memberships WHERE user_id = ?').bind(userId).first<{ n: number }>()
  if (left!.n === 0) await revokeSessions(db, userId, now)
}

export async function removePerson(db: D1Database, userId: string, now: number): Promise<void> {
  await db.batch([
    db.prepare('UPDATE users SET removed_at = ? WHERE id = ?').bind(now, userId),
    db.prepare('DELETE FROM memberships WHERE user_id = ?').bind(userId),
    db.prepare('UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL').bind(now, userId),
    db.prepare('UPDATE invites SET cancelled_at = ? WHERE user_id = ? AND used_at IS NULL AND cancelled_at IS NULL').bind(now, userId),
  ])
}

/**
 * A fresh code for a person who lost theirs or has a new phone. It carries their current households, or, for someone
 * who has not joined yet, the households of their pending invite. Earlier unused codes are cancelled, so only one is live.
 */
export async function issueNewPhoneCode(db: D1Database, userId: string, now: number) {
  const user = await db.prepare('SELECT removed_at FROM users WHERE id = ?').bind(userId).first<{ removed_at: number | null }>()
  if (!user || user.removed_at !== null) throw new Error('Unknown or removed person')
  const { results } = await db.prepare('SELECT household_id FROM memberships WHERE user_id = ?').bind(userId).all<{ household_id: string }>()
  let householdIds = results.map((r) => r.household_id)
  if (householdIds.length === 0) {
    const pending = await db.prepare(
      `SELECT household_ids FROM invites WHERE user_id = ? AND used_at IS NULL AND cancelled_at IS NULL AND expires_at > ?
       ORDER BY created_at DESC LIMIT 1`,
    ).bind(userId, now).first<{ household_ids: string }>()
    if (!pending) throw new Error('This person belongs to no household and has no pending invite. Create them again with a household.')
    householdIds = JSON.parse(pending.household_ids) as string[]
  }
  await db.prepare('UPDATE invites SET cancelled_at = ? WHERE user_id = ? AND used_at IS NULL AND cancelled_at IS NULL').bind(now, userId).run()
  return createInvite(db, { userId, householdIds, now })
}

export const signOutEverywhere = revokeSessions

export type Device = { sessionId: string; userId: string; person: string; deviceLabel: string; build: number; lastSeenAt: number }

export async function listDevices(db: D1Database): Promise<Device[]> {
  const { results } = await db.prepare(
    `SELECT s.id AS sessionId, s.user_id AS userId, u.name AS person, s.device_label AS deviceLabel,
            s.build_number AS build, s.last_seen_at AS lastSeenAt
     FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.revoked_at IS NULL ORDER BY u.name, s.last_seen_at DESC`,
  ).all<Device>()
  return results
}
