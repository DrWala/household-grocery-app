import { categoryPositionId, sourceId } from '../../shared/sync/schema'
import type { Op } from '../../shared/sync/types'
import { mutate } from '../db/mutate'
import { upsert, type DataCtx } from './ops'
import { positionAfter } from './positions'

/**
 * Everything about changing the order of things lives here, so the idea can be changed in one place.
 * Order is a sort key (text) on the row being ordered: an item's link to a place and shop (that is what puts an
 * entry in order), a category's row in category_positions, or a shop. Moving one thing changes one row.
 */

const ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyz'
const MAX_KEY = 40 // keys are allowed 64 characters; past this we re-space the list instead of growing them

/** A sort key strictly between `a` and `b` (either may be missing: start or end of the list). */
export function positionBetween(a?: string, b?: string): string {
  return mid(a ?? '', b ? b : undefined)
}

function mid(a: string, b: string | undefined): string {
  if (b !== undefined) {
    let n = 0
    while ((a[n] ?? '0') === b[n]) n++
    if (n > 0) return b.slice(0, n) + mid(a.slice(n), b.slice(n) || undefined)
  }
  const da = a ? ALPHABET.indexOf(a[0]) : 0
  const db = b !== undefined ? ALPHABET.indexOf(b[0]) : ALPHABET.length
  if (db - da > 1) return ALPHABET[Math.round((da + db) / 2)]
  if (b !== undefined && b.length > 1) return b.slice(0, 1)
  return ALPHABET[da] + mid(a.slice(1), undefined)
}

/** Evenly spaced keys for `n` rows, used when keys have grown too long. */
const evenKeys = (n: number): string[] => Array.from({ length: n }, (_, i) => (i + 1).toString(36).padStart(3, '0') + 'a')

export type Positioned = { id: string; position?: unknown }
export type MoveTo = number | 'up' | 'down'

/**
 * `rows` are in the order shown. Returns the rows whose key must change so that `id` ends up at `to`: usually just
 * that one row. Rows with no key yet are given one, in the order shown.
 */
export function planMove(rows: Positioned[], id: string, to: MoveTo): Array<{ id: string; position: string }> {
  const from = rows.findIndex((r) => r.id === id)
  if (from < 0) return []
  const target = Math.max(0, Math.min(rows.length - 1, to === 'up' ? from - 1 : to === 'down' ? from + 1 : to))
  if (target === from) return []

  const changes = new Map<string, string>()
  let last: string | undefined
  const keyed = rows.map((r) => {
    let position = typeof r.position === 'string' && r.position ? r.position : undefined
    if (!position) { position = positionAfter(last); changes.set(r.id, position) }
    last = position
    return { id: r.id, position }
  })

  const moved = keyed[from]
  const rest = keyed.filter((r) => r.id !== id)
  const key = positionBetween(rest[target - 1]?.position, rest[target]?.position)
  const before = rest[target - 1]?.position, after = rest[target]?.position
  const between = (before === undefined || before.localeCompare(key, 'en') < 0) && (after === undefined || key.localeCompare(after, 'en') < 0)
  if (key.length <= MAX_KEY && between) {
    changes.set(id, key)
  } else {
    const ordered = [...rest.slice(0, target), moved, ...rest.slice(target)]
    const keys = evenKeys(ordered.length)
    changes.clear()
    ordered.forEach((r, i) => { if (r.position !== keys[i]) changes.set(r.id, keys[i]) })
  }
  return [...changes].map(([rowId, position]) => ({ id: rowId, position }))
}

const send = (c: DataCtx, ops: Op[]) => ops.length ? mutate(c.db, c.householdId, c.userId, ops) : Promise.resolve()

/** Moves an item's entry within the order shown (`visibleItemIds`). The order is the item's link to that place and shop. */
export async function moveEntry(c: DataCtx, placeId: string, shopId: string | null, itemId: string, visibleItemIds: string[], to: MoveTo): Promise<void> {
  const rows = await Promise.all(visibleItemIds.map(async (id) => ({ id, position: (await c.db.sources.get(sourceId(id, placeId, shopId)))?.position })))
  const changes = planMove(rows, itemId, to)
  // The server needs the keys that make up a source's id in every change to it, not only the new position.
  await send(c, changes.map((ch) => upsert('sources', sourceId(ch.id, placeId, shopId), { item_id: ch.id, place_id: placeId, shop_id: shopId ?? '', position: ch.position })))
}

/** Moves a category within one shop group of a place. Categories nobody has ordered yet get a place as they are shown. */
export async function moveCategory(c: DataCtx, placeId: string, shopId: string | null, categoryId: string, visibleCategoryIds: string[], to: MoveTo): Promise<void> {
  const rows = await Promise.all(visibleCategoryIds.map(async (id) => ({ id, position: (await c.db.category_positions.get(categoryPositionId(placeId, shopId, id)))?.position })))
  const changes = planMove(rows, categoryId, to)
  await send(c, changes.map((ch) => upsert('category_positions', categoryPositionId(placeId, shopId, ch.id), { place_id: placeId, shop_id: shopId ?? '', category_id: ch.id, position: ch.position })))
}

/** Moves a shop within its place. */
export async function moveShop(c: DataCtx, _placeId: string, shopId: string, visibleShopIds: string[], to: MoveTo): Promise<void> {
  const rows = await Promise.all(visibleShopIds.map(async (id) => ({ id, position: (await c.db.shops.get(id))?.position })))
  const changes = planMove(rows, shopId, to)
  await send(c, changes.map((ch) => upsert('shops', ch.id, { position: ch.position })))
}
