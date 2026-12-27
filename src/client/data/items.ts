import { mutate } from '../db/mutate'
import { now } from '../../shared/clock'
import { newId } from '../../shared/ids'
import { sourceId } from '../../shared/sync/schema'
import type { Op } from '../../shared/sync/types'
import { cleanName, remove, upsert, ValidationError, type DataCtx } from './ops'
import { positionAfter } from './positions'

export type SourceInput = { placeId: string; shopId: string | null }

const send = (c: DataCtx, ops: Op[]) => mutate(c.db, c.householdId, c.userId, ops)

async function livePlace(c: DataCtx, placeId: string, shopId: string | null) {
  const place = await c.db.places.get(placeId)
  if (!place || place.household_id !== c.householdId || place.deleted_at !== null) throw new ValidationError('That place is not there any more.')
  if (shopId) {
    const shop = await c.db.shops.get(shopId)
    if (!shop || shop.household_id !== c.householdId || shop.deleted_at !== null || shop.place_id !== placeId) throw new ValidationError('That shop is not there any more.')
  }
}

const sourceOp = (itemId: string, s: SourceInput, position = 'a'): Op =>
  upsert('sources', sourceId(itemId, s.placeId, s.shopId), { item_id: itemId, place_id: s.placeId, shop_id: s.shopId ?? '', position })

/** One change for the item and one for each place it can be bought at, all saved together or not at all. */
export async function addItem(c: DataCtx, input: { name: string; categoryId: string | null; note: string; sources: SourceInput[] }): Promise<string> {
  const name = cleanName(input.name)
  for (const s of input.sources) await livePlace(c, s.placeId, s.shopId)
  const id = newId()
  await send(c, [
    upsert('items', id, { name, category_id: input.categoryId, note: input.note.trim().slice(0, 500), at_home: '', at_home_updated_at: null, hidden_at: null }),
    ...input.sources.map((s) => sourceOp(id, s)),
  ])
  return id
}

export async function editItem(c: DataCtx, id: string, patch: { name?: string; categoryId?: string | null; note?: string }): Promise<void> {
  const fields: Record<string, string | null> = {}
  if (patch.name !== undefined) fields.name = cleanName(patch.name)
  if (patch.categoryId !== undefined) fields.category_id = patch.categoryId
  if (patch.note !== undefined) fields.note = patch.note.trim().slice(0, 500)
  await send(c, [upsert('items', id, fields)])
}

export const hideItem = (c: DataCtx, id: string) => send(c, [upsert('items', id, { hidden_at: now() })])
export const unhideItem = (c: DataCtx, id: string) => send(c, [upsert('items', id, { hidden_at: null })])

/** The same item, place and shop always give the same id, so two phones linking at once make one row. */
export async function linkSource(c: DataCtx, itemId: string, placeId: string, shopId: string | null): Promise<void> {
  await livePlace(c, placeId, shopId)
  await send(c, [sourceOp(itemId, { placeId, shopId }, positionAfter())])
}

export const unlinkSource = (c: DataCtx, itemId: string, placeId: string, shopId: string | null) =>
  send(c, [remove('sources', sourceId(itemId, placeId, shopId))])
