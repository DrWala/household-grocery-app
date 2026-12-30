import { now } from '../../shared/clock'
import { newId } from '../../shared/ids'
import { sourceId } from '../../shared/sync/schema'
import type { Op, Row } from '../../shared/sync/types'
import { mutate } from '../db/mutate'
import { bottomPosition } from './items'
import { cleanName, upsert, ValidationError, type DataCtx } from './ops'

/** Runs one change at a time per key, so a quick double tap sees the result of the first tap instead of racing it. */
const chains = new Map<string, Promise<unknown>>()
function serial<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const run = (chains.get(key) ?? Promise.resolve()).catch(() => undefined).then(fn)
  const tail = run.catch(() => undefined)
  chains.set(key, tail)
  void tail.then(() => { if (chains.get(key) === tail) chains.delete(key) })
  return run
}

const send = (c: DataCtx, ops: Op[]) => mutate(c.db, c.householdId, c.userId, ops)
const live = (r: Row | undefined, c: DataCtx): r is Row => !!r && r.household_id === c.householdId && r.deleted_at === null

async function check(c: DataCtx, itemId: string, placeId: string, shopId: string | null): Promise<void> {
  const item = await c.db.items.get(itemId)
  if (!live(item, c) || item.hidden_at) throw new ValidationError('That item is hidden or not there any more.')
  const place = await c.db.places.get(placeId)
  if (!live(place, c) || place.hidden_at) throw new ValidationError('That place is hidden or not there any more.')
  if (shopId) {
    const shop = await c.db.shops.get(shopId)
    if (!live(shop, c) || shop.hidden_at || shop.place_id !== placeId) throw new ValidationError('That shop is hidden or not there any more.')
  }
}

/** The item's link to the place, if it is missing: put at the bottom of its heading (new items go at the bottom). */
async function sourceOpIfMissing(c: DataCtx, itemId: string, placeId: string, shopId: string | null): Promise<Op[]> {
  const existing = await c.db.sources.get(sourceId(itemId, placeId, shopId))
  if (existing && existing.deleted_at === null) return []
  return [upsert('sources', sourceId(itemId, placeId, shopId), { item_id: itemId, place_id: placeId, shop_id: shopId ?? '', position: await bottomPosition(c, placeId, shopId) })]
}

export type EntryInput = { itemId: string; placeId: string; shopId: string | null; quantity: string; note?: string }

async function newEntryOps(c: DataCtx, input: EntryInput): Promise<{ id: string; ops: Op[] }> {
  await check(c, input.itemId, input.placeId, input.shopId)
  const id = newId()
  return {
    id,
    ops: [
      ...(await sourceOpIfMissing(c, input.itemId, input.placeId, input.shopId)),
      upsert('entries', id, {
        item_id: input.itemId, place_id: input.placeId, shop_id: input.shopId ?? '', quantity: input.quantity.trim().slice(0, 120), note: (input.note ?? '').trim().slice(0, 500),
        status: 'to_buy', added_by: c.userId, cleared_at: null, cleared_by: '', clear_reason: '',
      }),
    ],
  }
}

/** Puts an item on a place's list. Quantity may be blank. Links the item to the place if it was not already. */
export function addEntry(c: DataCtx, input: EntryInput): Promise<string> {
  return serial(`add:${c.householdId}:${input.itemId}:${input.placeId}:${input.shopId ?? ''}`, async () => {
    // Already waiting on that list, under any shop (a double tap, "Put back" pressed twice, or the item listed under two shops): that entry is the answer.
    const open = (await c.db.entries.where('household_id').equals(c.householdId).toArray())
      .find((e) => e.deleted_at === null && e.status === 'to_buy' && e.item_id === input.itemId && e.place_id === input.placeId)
    if (open) return open.id
    const { id, ops } = await newEntryOps(c, input)
    await send(c, ops)
    return id
  })
}

/** An entry still waiting to be bought on that list, so a caller can offer to edit it instead of adding a second. */
export async function findOpenEntry(c: DataCtx, itemId: string, placeId: string): Promise<Row | undefined> {
  return (await c.db.entries.where('household_id').equals(c.householdId).toArray())
    .find((e) => e.deleted_at === null && e.status === 'to_buy' && e.item_id === itemId && e.place_id === placeId)
}

export async function editEntry(c: DataCtx, id: string, patch: { quantity?: string; note?: string; shopId?: string | null }): Promise<void> {
  const fields: Record<string, string> = {}
  if (patch.quantity !== undefined) fields.quantity = patch.quantity.trim().slice(0, 120)
  if (patch.note !== undefined) fields.note = patch.note.trim().slice(0, 500)
  if (patch.shopId !== undefined) fields.shop_id = patch.shopId ?? ''
  if (!Object.keys(fields).length) return
  await send(c, [upsert('entries', id, fields)])
}

export const removeEntry = (c: DataCtx, id: string) => send(c, [upsert('entries', id, { status: 'removed' })])

/** Undo of removeEntry: the same entry, with its quantity and note, unless the item has been put on that list again since. */
export async function restoreEntry(c: DataCtx, id: string): Promise<void> {
  const e = await c.db.entries.get(id)
  if (!live(e, c) || e.status !== 'removed') return
  const again = (await c.db.entries.where('household_id').equals(c.householdId).toArray())
    .some((x) => x.deleted_at === null && x.status === 'to_buy' && x.item_id === e.item_id && x.place_id === e.place_id)
  if (!again) await send(c, [upsert('entries', id, { status: 'to_buy' })])
}

const validTicks = async (c: DataCtx, entryId: string) =>
  (await c.db.ticks.where('household_id').equals(c.householdId).toArray())
    .filter((t) => t.deleted_at === null && t.entry_id === entryId && t.unticked_at === null)
    .sort((a, b) => Number(a.ticked_at) - Number(b.ticked_at))

const tickOps = (c: DataCtx, entryId: string): Op[] => [
  upsert('ticks', newId(), { entry_id: entryId, user_id: c.userId, ticked_at: now(), unticked_at: null, bought_note: '' }),
  upsert('entries', entryId, { status: 'in_basket' }),
]

/** Puts an entry in the basket: a tick row (who and when) and the new status, together. */
export const tick = (c: DataCtx, entryId: string): Promise<void> => serial(`tick:${c.householdId}:${entryId}`, () => tickNow(c, entryId))
async function tickNow(c: DataCtx, entryId: string): Promise<void> {
  const entry = await c.db.entries.get(entryId)
  if (!live(entry, c) || entry.status !== 'to_buy') return
  await send(c, tickOps(c, entryId))
}

/** Tapping a ticked entry again: your own tick ends first, otherwise the latest one. It leaves the basket when none are left. */
export const untick = (c: DataCtx, entryId: string): Promise<void> => serial(`tick:${c.householdId}:${entryId}`, () => untickNow(c, entryId))
async function untickNow(c: DataCtx, entryId: string): Promise<void> {
  const entry = await c.db.entries.get(entryId)
  if (!live(entry, c) || entry.status !== 'in_basket') return
  const valid = await validTicks(c, entryId)
  const target = valid.find((t) => t.user_id === c.userId) ?? valid[valid.length - 1]
  const ops: Op[] = []
  if (target) ops.push(upsert('ticks', target.id, { unticked_at: now() }))
  if (valid.length <= 1) ops.push(upsert('entries', entryId, { status: 'to_buy' }))
  await send(c, ops)
}

/** What was actually bought, on the current tick ("got Assam tea instead"). */
export async function setBoughtNote(c: DataCtx, entryId: string, note: string): Promise<void> {
  const valid = await validTicks(c, entryId)
  const target = valid.find((t) => t.user_id === c.userId) ?? valid[valid.length - 1]
  if (!target) return
  await send(c, [upsert('ticks', target.id, { bought_note: note.trim().slice(0, 500) })])
}

/** Bought some but not all: this entry goes in the basket and a new one for the rest stays on the list. */
export async function stillNeedMore(c: DataCtx, entryId: string, remaining: string): Promise<string> {
  const entry = await c.db.entries.get(entryId)
  if (!live(entry, c)) throw new ValidationError('That entry is not there any more.')
  const fresh = await newEntryOps(c, { itemId: entry.item_id as string, placeId: entry.place_id as string, shopId: (entry.shop_id as string) || null, quantity: remaining, note: entry.note as string })
  await send(c, [...(entry.status === 'to_buy' ? tickOps(c, entryId) : []), ...fresh.ops])
  return fresh.id
}

export type FinishPlan = {
  clear: string[]
  /** In the basket but not actually bought: their ticks end and they go back under To buy (then remove/move may apply). */
  unbuy?: string[]
  remove: string[]
  move: Array<{ id: string; placeId: string; shopId: string | null }>
}

/**
 * Finishing a trip: clears exactly the listed entries that are in the basket (anything else listed is skipped and
 * reported), removes the ones to drop and moves the ones to another place. One group of changes.
 */
export async function finishShopping(c: DataCtx, plan: FinishPlan): Promise<{ cleared: number; skipped: string[] }> {
  const ops: Op[] = []
  const skipped: string[] = []
  let cleared = 0
  const at = now()
  for (const id of plan.clear) {
    const e = await c.db.entries.get(id)
    if (!live(e, c) || e.status !== 'in_basket') { skipped.push(id); continue }
    ops.push(upsert('entries', id, { status: 'cleared', cleared_at: at, cleared_by: c.userId, clear_reason: 'finished' }))
    cleared++
  }
  const unbought = new Set<string>()
  for (const id of plan.unbuy ?? []) {
    const e = await c.db.entries.get(id)
    if (!live(e, c) || e.status !== 'in_basket') continue
    unbought.add(id)
    const valid = await validTicks(c, id)
    const mine = valid.filter((t) => t.user_id === c.userId)
    for (const t of mine) ops.push(upsert('ticks', t.id, { unticked_at: at }))
    // Someone else also ticked it: they did buy it, so it stays in the basket for them.
    const othersLeft = valid.length > mine.length
    if (plan.remove.includes(id)) continue
    if (!othersLeft) ops.push(upsert('entries', id, { status: 'to_buy' }))
  }
  for (const id of plan.remove) {
    const e = await c.db.entries.get(id)
    if (live(e, c) && e.status !== 'cleared') ops.push(upsert('entries', id, { status: 'removed' }))
  }
  for (const m of plan.move) {
    const e = await c.db.entries.get(m.id)
    if (!live(e, c) || (e.status !== 'to_buy' && !unbought.has(m.id))) continue
    await check(c, e.item_id as string, m.placeId, m.shopId)
    ops.push(...(await sourceOpIfMissing(c, e.item_id as string, m.placeId, m.shopId)))
    ops.push(upsert('entries', m.id, { place_id: m.placeId, shop_id: m.shopId ?? '' }))
  }
  if (ops.length) await send(c, ops)
  return { cleared, skipped }
}

/** A new open entry like an earlier one (Recently bought → "Put back on list"). */
export async function putBack(c: DataCtx, entryId: string): Promise<string> {
  const entry = await c.db.entries.get(entryId)
  if (!live(entry, c)) throw new ValidationError('That entry is not there any more.')
  return addEntry(c, { itemId: entry.item_id as string, placeId: entry.place_id as string, shopId: (entry.shop_id as string) || null, quantity: entry.quantity as string, note: entry.note as string })
}

/** Moves an open entry to another place or shop, linking the item there if needed. */
export const moveToList = (c: DataCtx, entryId: string, placeId: string, shopId: string | null) =>
  finishShopping(c, { clear: [], remove: [], move: [{ id: entryId, placeId, shopId }] })

/** A brand-new item put straight on a list: the item, its link to the place and the entry, saved together. */
export async function addNewItemToList(c: DataCtx, input: { name: string; categoryId: string | null; placeId: string; shopId: string | null; quantity: string; note?: string }): Promise<{ itemId: string; entryId: string }> {
  const name = cleanName(input.name)
  const place = await c.db.places.get(input.placeId)
  if (!live(place, c) || place.hidden_at) throw new ValidationError('That place is hidden or not there any more.')
  if (input.shopId) {
    const shop = await c.db.shops.get(input.shopId)
    if (!live(shop, c) || shop.hidden_at || shop.place_id !== input.placeId) throw new ValidationError('That shop is hidden or not there any more.')
  }
  const itemId = newId()
  const entryId = newId()
  await send(c, [
    upsert('items', itemId, { name, category_id: input.categoryId, note: '', at_home: '', at_home_updated_at: null, hidden_at: null }),
    upsert('sources', sourceId(itemId, input.placeId, input.shopId), { item_id: itemId, place_id: input.placeId, shop_id: input.shopId ?? '', position: await bottomPosition(c, input.placeId, input.shopId) }),
    upsert('entries', entryId, {
      item_id: itemId, place_id: input.placeId, shop_id: input.shopId ?? '', quantity: input.quantity.trim().slice(0, 120), note: (input.note ?? '').trim().slice(0, 500),
      status: 'to_buy', added_by: c.userId, cleared_at: null, cleared_by: '', clear_reason: '',
    }),
  ])
  return { itemId, entryId }
}

/** Takes an item off every list it is on and hides it, together. */
export async function hideItemAndRemoveEntries(c: DataCtx, itemId: string): Promise<void> {
  const open = (await c.db.entries.where('household_id').equals(c.householdId).toArray())
    .filter((e) => e.deleted_at === null && e.item_id === itemId && (e.status === 'to_buy' || e.status === 'in_basket'))
  await send(c, [...open.map((e) => upsert('entries', e.id, { status: 'removed' })), upsert('items', itemId, { hidden_at: now() })])
}
