import { ValidationError, type DataCtx } from './ops'

export type HideCheck = { ok: true } | { ok: false; openEntries: number; message: string }

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many)

/**
 * Hiding a place, shop or item that still has things on a list would make them vanish from the screen
 * (spec 3.7), so it is refused with a message until they are moved, removed or cleared.
 */
export async function canHide(c: DataCtx, kind: 'place' | 'shop' | 'item', id: string): Promise<HideCheck> {
  const field = kind === 'place' ? 'place_id' : kind === 'shop' ? 'shop_id' : 'item_id'
  const openEntries = (await c.db.entries.where('household_id').equals(c.householdId).toArray())
    .filter((e) => e.deleted_at === null && (e.status === 'to_buy' || e.status === 'in_basket') && e[field] === id).length
  if (!openEntries) return { ok: true }
  const message = kind === 'item'
    ? `This item is still on ${openEntries} ${plural(openEntries, 'list', 'lists')}. Take it off first.`
    : `${openEntries} ${plural(openEntries, 'item is', 'items are')} still on this ${kind === 'place' ? 'list' : 'shop'}. Move or remove ${plural(openEntries, 'it', 'them')} first.`
  return { ok: false, openEntries, message }
}

export async function requireCanHide(c: DataCtx, kind: 'place' | 'shop' | 'item', id: string): Promise<void> {
  const check = await canHide(c, kind, id)
  if (!check.ok) throw new ValidationError(check.message)
}
