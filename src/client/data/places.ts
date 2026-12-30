import { mutate } from '../db/mutate'
import { now } from '../../shared/clock'
import { newId } from '../../shared/ids'
import { cleanName, remove, upsert, ValidationError, type DataCtx } from './ops'
import { requireCanHide } from './guards'
import { positionAfter } from './positions'

export { ValidationError }

const send = (c: DataCtx, ...ops: Parameters<typeof mutate>[3]) => mutate(c.db, c.householdId, c.userId, ops)
const lastPosition = (rows: Array<Record<string, unknown>>) => rows.map((r) => String(r.position ?? '')).sort().at(-1)

async function requireLive(c: DataCtx, table: 'places' | 'shops' | 'categories', id: string, message: string) {
  const row = await c.db[table].get(id)
  if (!row || row.household_id !== c.householdId || row.deleted_at !== null) throw new ValidationError(message)
}

export async function addPlace(c: DataCtx, rawName: string): Promise<string> {
  const name = cleanName(rawName, 'name')
  const id = newId()
  const position = positionAfter(lastPosition(await c.db.places.where('household_id').equals(c.householdId).toArray()))
  await send(c, upsert('places', id, { name, position, show_at_home: false, hidden_at: null }))
  return id
}

export async function renamePlace(c: DataCtx, id: string, rawName: string): Promise<void> {
  await send(c, upsert('places', id, { name: cleanName(rawName) }))
}

export async function setShowAtHome(c: DataCtx, id: string, on: boolean): Promise<void> {
  await send(c, upsert('places', id, { show_at_home: on }))
}

export async function hidePlace(c: DataCtx, id: string): Promise<void> {
  await requireCanHide(c, 'place', id)
  await send(c, upsert('places', id, { hidden_at: now() }))
}
export const unhidePlace = (c: DataCtx, id: string) => send(c, upsert('places', id, { hidden_at: null }))

export async function addShop(c: DataCtx, placeId: string, rawName: string, note: string): Promise<string> {
  const name = cleanName(rawName)
  await requireLive(c, 'places', placeId, 'That place is not there any more.')
  const id = newId()
  const mine = (await c.db.shops.where('household_id').equals(c.householdId).toArray()).filter((s) => s.place_id === placeId)
  await send(c, upsert('shops', id, { place_id: placeId, name, note: note.trim().slice(0, 500), position: positionAfter(lastPosition(mine)), hidden_at: null }))
  return id
}

export async function editShop(c: DataCtx, id: string, patch: { name?: string; note?: string }): Promise<void> {
  const fields: Record<string, string> = {}
  if (patch.name !== undefined) fields.name = cleanName(patch.name)
  if (patch.note !== undefined) fields.note = patch.note.trim().slice(0, 500)
  await send(c, upsert('shops', id, fields))
}

export async function hideShop(c: DataCtx, id: string): Promise<void> {
  await requireCanHide(c, 'shop', id)
  await send(c, upsert('shops', id, { hidden_at: now() }))
}
export const unhideShop = (c: DataCtx, id: string) => send(c, upsert('shops', id, { hidden_at: null }))

export async function addCategory(c: DataCtx, rawName: string): Promise<string> {
  const id = newId()
  await send(c, upsert('categories', id, { name: cleanName(rawName) }))
  return id
}

export async function renameCategory(c: DataCtx, id: string, rawName: string): Promise<void> {
  await send(c, upsert('categories', id, { name: cleanName(rawName) }))
}

const itemsUsing = async (c: DataCtx, categoryId: string) =>
  (await c.db.items.where('household_id').equals(c.householdId).toArray()).filter((i) => i.deleted_at === null && i.category_id === categoryId)

export async function categoryUseCount(c: DataCtx, categoryId: string): Promise<number> {
  return (await itemsUsing(c, categoryId)).length
}

/** Deletes a category in one change set: its items lose the category (they show under "Other") and keep everything else. */
export async function deleteCategory(c: DataCtx, id: string): Promise<void> {
  const used = await itemsUsing(c, id)
  await send(c, ...used.map((i) => upsert('items', i.id, { category_id: null })), remove('categories', id))
}

export { remove }
