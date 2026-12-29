import type { RejectReason, Row, SyncedTable, Op } from './types'

/** Free-plan limits per request, so longer queues are sent in rounds. */
export const MAX_OPS_PER_SYNC = 25

export type SyncRequest = { householdId: string; since: number; syncVersion: string; ops: Op[]; build: number }

export type Rejection = { id: string; reason: RejectReason; message: string }

export type SyncResponse = {
  rev: number
  syncVersion: string
  /** True when `rows` is a complete copy and the phone should replace its local data. */
  full: boolean
  rows: Partial<Record<SyncedTable, Row[]>>
  applied: string[]
  rejected: Rejection[]
  minimumBuild: number
  /** The app is older than the minimum: operations were accepted but no new data is sent. */
  blocked: boolean
  serverTime: number
}

export const REJECT_MESSAGES: Record<RejectReason, string> = {
  unsupported_version: 'This change came from a much older version of the app and could not be applied.',
  unknown_table: 'This change was about something the app does not know about, so it was skipped.',
  unknown_field: 'This change had a detail the app does not know about, so it was skipped.',
  bad_type: 'This change had a value in the wrong form, so it was skipped.',
  missing_field: 'This change was missing a required detail, so it was skipped.',
  bad_id: 'This change had an invalid identifier, so it was skipped.',
  too_long: 'This change had text that was too long, so it was skipped.',
  bad_reference: 'This change pointed at a place, shop, item or category that no longer exists, so it was skipped.',
  unknown_household: 'This change was for a household you do not belong to, so it was skipped.',
}
