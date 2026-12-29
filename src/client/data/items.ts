import { mutate } from '../db/mutate'
import { now } from '../../shared/clock'
import { newId } from '../../shared/ids'
import { sourceId } from '../../shared/sync/schema'
import type { Op } from '../../shared/sync/types'
import { requireCanHide } from './guards'
import { cleanName, remove, upsert, ValidationError, type DataCtx } from './ops'
import { byPosition, positionAfter } from './positions'

export type SourceInput = { placeId: string; shopId: string | null }

const send = (c: DataCtx, ops: Op[]) => mutate(c.db, c.householdId, c.userId, ops)

/** A category that is gone counts as no category, so the server never sees a reference to something deleted. */
async function liveCategory(c: DataCtx, id: string | null): Promise<string | null> {
  if (!id) return null
  const cat = await c.db.categories.get(id)
  return cat && cat.household_id === c.householdId && cat.deleted_at === null ? id : null
}

async function livePlace(c: DataCtx, placeId: string, shopId: string | null) {
  const place = await c.db.places.get(placeId)
  if (!place || place.household_id !== c.householdId || place.deleted_at !== null) throw new ValidationError('That place is not there any more.')
  if (shopId) {
    const shop = await c.db.shops.get(shopId)
    if (!shop || shop.household_id !== c.householdId || shop.deleted_at !== null || shop.place_id !== placeId) throw new ValidationError('That shop is not there any more.')
  }
}

/** A sort key that puts something at the bottom of one place-and-shop heading (new items go at the bottom). */
export async function bottomPosition(c: DataCtx, placeId: string, shopId: string | null, extra: string[] = []): Promise<string> {
  const siblings = (await c.db.sources.where('household_id').equals(c.householdId).toArray())
    .filter((s) => s.deleted_at === null && s.place_id === placeId && (s.shop_id || '') === (shopId ?? ''))
    .sort(byPosition)
  const keys = [...siblings.map((s) => String(s.position ?? '')), ...extra].sort((a, b) => a.localeCompare(b, 'en'))
  return positionAfter(keys[keys.length - 1])
}

const sourceOp = (itemId: string, s: SourceInput, position = 'a'): Op =>
  upsert('sources', sourceId(itemId, s.placeId, s.shopId), { item_id: itemId, place_id: s.placeId, shop_id: s.shopId ?? '', position })

/** One change for the item and one for each place it can be bought at, all saved together or not at all. */
export async function addItem(c: DataCtx, input: { name: string; categoryId: string | null; note: string; sources: SourceInput[] }): Promise<string> {
  const name = cleanName(input.name)
  for (const s of input.sources) await livePlace(c, s.placeId, s.shopId)
  const categoryId = await liveCategory(c, input.categoryId)
  const id = newId()
  const sources: Op[] = []
  const taken = new Map<string, string[]>()
  for (const s of input.sources) {
    const k = `${s.placeId}|${s.shopId ?? ''}`
    const position = await bottomPosition(c, s.placeId, s.shopId, taken.get(k))
    taken.set(k, [...(taken.get(k) ?? []), position])
    sources.push(sourceOp(id, s, position))
  }
  await send(c, [
    upsert('items', id, { name, category_id: categoryId, note: input.note.trim().slice(0, 500), at_home: '', at_home_updated_at: null, hidden_at: null }),
    ...sources,
  ])
  return id
}

export async function editItem(c: DataCtx, id: string, patch: { name?: string; categoryId?: string | null; note?: string }): Promise<void> {
  const fields: Record<string, string | null> = {}
  if (patch.name !== undefined) fields.name = cleanName(patch.name)
  if (patch.categoryId !== undefined) fields.category_id = await liveCategory(c, patch.categoryId)
  if (patch.note !== undefined) fields.note = patch.note.trim().slice(0, 500)
  await send(c, [upsert('items', id, fields)])
}

/** The free-text "At home quantity" of an item, with the time it was last updated. Nothing is calculated from it. */
export const setAtHome = (c: DataCtx, id: string, text: string) =>
  send(c, [upsert('items', id, { at_home: text.trim().slice(0, 120), at_home_updated_at: now() })])

export async function hideItem(c: DataCtx, id: string): Promise<void> {
  await requireCanHide(c, 'item', id)
  await send(c, [upsert('items', id, { hidden_at: now() })])
}
export const unhideItem = (c: DataCtx, id: string) => send(c, [upsert('items', id, { hidden_at: null })])

/** The same item, place and shop always give the same id, so two phones linking at once make one row. */
export async function linkSource(c: DataCtx, itemId: string, placeId: string, shopId: string | null): Promise<void> {
  await livePlace(c, placeId, shopId)
  await send(c, [sourceOp(itemId, { placeId, shopId }, await bottomPosition(c, placeId, shopId))])
}

export const unlinkSource = (c: DataCtx, itemId: string, placeId: string, shopId: string | null) =>
  send(c, [remove('sources', sourceId(itemId, placeId, shopId))])
