import { useLiveQuery } from 'dexie-react-hooks'
import { categoryPositionId, sourceId } from '../../shared/sync/schema'
import type { Row } from '../../shared/sync/types'
import type { GroceryDb } from '../db/db'
import { useDataCtx } from './hooks'
import { loadMembers, memberName, useMembers } from './members'
import { byPosition } from './positions'

export type EntryView = {
  entry: Row
  item: Row
  quantity: string
  note: string
  itemNote: string
  itemHidden: boolean
  tickedBy?: string
  tickedById?: string
  /** Everyone whose tick on this entry is still valid (more than one when two people ticked it). */
  tickers?: Array<{ id: string; name: string }>
  tickedAt?: number
}
export type CategoryGroup<T> = { categoryId: string | null; name: string; showName: boolean; entries: T[] }
export type ShopGroup = { shopId: string | null; shopName: string; shopNote: string; showShopName: boolean; categories: CategoryGroup<EntryView>[] }
export type PlaceListView = { toBuy: ShopGroup[]; basket: EntryView[]; progress: { done: number; total: number } }

export type PlanItem = {
  item: Row
  sourceId: string
  onThisList: Row | null
  onOtherList: { placeName: string; entryId: string } | null
  onOtherListQuantity: string
  lastBought: { at: number; placeName: string; person: string } | null
  atHome: string
  atHomeUpdatedAt: number | null
}
export type PlanGroup = { shopId: string | null; shopName: string; shopNote: string; showShopName: boolean; categories: Array<{ categoryId: string | null; name: string; showName: boolean; items: PlanItem[] }> }

const live = (r: Row) => r.deleted_at === null
const str = (v: unknown) => (typeof v === 'string' ? v : '')

/**
 * The one place that decides the order of things inside a category: the item's link to this place and shop.
 * (To give each entry its own position instead, change only this function and `order.ts`.)
 */
const itemOrder = (sources: Map<string, Row>, itemId: string, placeId: string, shopId: string | null, id: string) => ({
  id, position: sources.get(sourceId(itemId, placeId, shopId))?.position,
})

type Ctx = {
  items: Map<string, Row>; shops: Map<string, Row>; categories: Map<string, Row>; places: Map<string, Row>
  sources: Map<string, Row>; catPos: Map<string, Row>; ticks: Map<string, Row[]>
}

async function load(db: GroceryDb, householdId: string): Promise<Ctx & { entries: Row[] }> {
  const all = async (t: 'items' | 'shops' | 'categories' | 'places' | 'sources' | 'category_positions' | 'entries' | 'ticks') =>
    (await db[t].where('household_id').equals(householdId).toArray()).filter(live)
  const [items, shops, categories, places, sources, catPos, entries, ticks] = await Promise.all(
    (['items', 'shops', 'categories', 'places', 'sources', 'category_positions', 'entries', 'ticks'] as const).map(all))
  const byId = (rows: Row[]) => new Map(rows.map((r) => [r.id, r]))
  const tickMap = new Map<string, Row[]>()
  for (const t of ticks) if (t.unticked_at === null) tickMap.set(t.entry_id as string, [...(tickMap.get(t.entry_id as string) ?? []), t])
  for (const list of tickMap.values()) list.sort((a, b) => Number(a.ticked_at) - Number(b.ticked_at))
  return { items: byId(items), shops: byId(shops), categories: byId(categories), places: byId(places), sources: byId(sources), catPos: byId(catPos), ticks: tickMap, entries }
}

function groupBy<T extends { shopId: string | null; categoryId: string | null; order: { id: string; position?: unknown } }, R>(
  rows: T[], placeId: string, x: Ctx, make: (r: T) => R,
): Array<{ shopId: string | null; shopName: string; shopNote: string; showShopName: boolean; categories: Array<{ categoryId: string | null; name: string; showName: boolean; entries: R[] }> }> {
  const byShop = new Map<string, T[]>()
  for (const r of rows) byShop.set(r.shopId ?? '', [...(byShop.get(r.shopId ?? '') ?? []), r])
  const shopKeys = [...byShop.keys()].sort((a, b) => {
    if (a === '' || b === '') return a === '' ? 1 : -1 // "Any shop" last
    return byPosition(x.shops.get(a) ?? { id: a }, x.shops.get(b) ?? { id: b })
  })
  const anyShop = shopKeys.some((k) => k !== '')
  return shopKeys.map((shopKey) => {
    const shop = shopKey ? x.shops.get(shopKey) : undefined
    const shopId = shopKey || null
    const byCat = new Map<string, T[]>()
    for (const r of byShop.get(shopKey)!) byCat.set(r.categoryId ?? '', [...(byCat.get(r.categoryId ?? '') ?? []), r])
    const catKeys = [...byCat.keys()].sort((a, b) => {
      if (a === '' || b === '') return a === '' ? 1 : -1 // Other (no category) last
      const pa = x.catPos.get(categoryPositionId(placeId, shopId, a))?.position as string | undefined
      const pb = x.catPos.get(categoryPositionId(placeId, shopId, b))?.position as string | undefined
      if (pa && pb) return byPosition({ id: a, position: pa }, { id: b, position: pb })
      if (pa || pb) return pa ? -1 : 1 // ordered ones come before ones nobody has ordered
      return str(x.categories.get(a)?.name).localeCompare(str(x.categories.get(b)?.name), 'en')
    })
    return {
      shopId,
      shopName: shopKey ? str(shop?.name) || 'Unknown shop' : 'Any shop',
      shopNote: str(shop?.note),
      showShopName: anyShop,
      categories: catKeys.map((catKey) => ({
        categoryId: catKey || null,
        name: catKey ? str(x.categories.get(catKey)?.name) || 'Other' : 'Other',
        showName: catKeys.length > 1,
        entries: byCat.get(catKey)!.sort((a, b) => byPosition(a.order, b.order)).map(make),
      })),
    }
  })
}

type MergeableGroup = { shopId: string | null; shopName: string; shopNote: string; showShopName: boolean; categories: Array<{ categoryId: string | null; name: string; showName: boolean }> }

/**
 * The single-shop view: that shop's group and the "Any shop" group become one group named for the shop, since what can
 * be bought anywhere can be bought there too. Categories are merged (the shop's entries first), "Other" last.
 */
export function mergeAnyShop<T extends MergeableGroup>(groups: T[], shopId: string, key: 'entries' | 'items', shop: { name: string; note: string }): T[] {
  const own = groups.find((g) => g.shopId === shopId)
  const any = groups.find((g) => g.shopId === null)
  const base = own ?? any
  if (!base) return []
  const cats = new Map<string, Record<string, unknown>>()
  for (const g of [own, any]) {
    for (const cat of g?.categories ?? []) {
      const k = cat.categoryId ?? ''
      const have = cats.get(k)
      const mine = (cat as Record<string, unknown>)[key] as unknown[]
      if (have) have[key] = [...(have[key] as unknown[]), ...mine]
      else cats.set(k, { ...cat, [key]: [...mine] })
    }
  }
  const categories = [...cats.entries()].sort(([a], [b]) => (a === '' ? 1 : b === '' ? -1 : 0)).map(([, c]) => ({ ...c, showName: cats.size > 1 }))
  return [{ ...base, shopId, shopName: shop.name, shopNote: shop.note, showShopName: true, categories } as T]
}

/** What the shopping screen shows for one place: still to buy (by shop and category), the basket, and progress. */
export async function loadPlaceList(db: GroceryDb, householdId: string, placeId: string, names: Map<string, string>): Promise<PlaceListView> {
  const x = await load(db, householdId)
  const mine = x.entries.filter((e) => e.place_id === placeId && (e.status === 'to_buy' || e.status === 'in_basket') && x.items.has(e.item_id as string))
  const view = (e: Row): EntryView => {
    const item = x.items.get(e.item_id as string)!
    const t = x.ticks.get(e.id)?.at(-1)
    return { entry: e, item, quantity: str(e.quantity), note: str(e.note), itemNote: str(item.note), itemHidden: item.hidden_at !== null, ...(t ? { tickers: (x.ticks.get(e.id) ?? []).map((k) => ({ id: k.user_id as string, name: memberName(names, k.user_id as string) })), tickedBy: memberName(names, t.user_id as string), tickedById: t.user_id as string, tickedAt: Number(t.ticked_at) } : {}) }
  }
  const open = mine.filter((e) => e.status === 'to_buy')
  const toBuy = groupBy(
    open.map((e) => ({ e, shopId: (e.shop_id as string) || null, categoryId: x.categories.has(str(x.items.get(e.item_id as string)?.category_id)) ? str(x.items.get(e.item_id as string)?.category_id) : null })).map((r) => ({ ...r, order: itemOrder(x.sources, r.e.item_id as string, placeId, r.shopId, r.e.id) })),
    placeId, x, (r) => view(r.e),
  )
  const basket = mine.filter((e) => e.status === 'in_basket').map(view).sort((a, b) => (a.tickedAt ?? 0) - (b.tickedAt ?? 0))
  return { toBuy, basket, progress: { done: basket.length, total: open.length + basket.length } }
}

/** Every item that can be bought at a place, grouped like the list, with what is on which list and when last bought. */
export async function loadPlanList(db: GroceryDb, householdId: string, placeId: string, names: Map<string, string>): Promise<PlanGroup[]> {
  const x = await load(db, householdId)
  const open = x.entries.filter((e) => e.status === 'to_buy' || e.status === 'in_basket')
  const cleared = x.entries.filter((e) => e.status === 'cleared' && e.cleared_at !== null)
  const rows = [...x.sources.values()]
    .filter((s) => s.place_id === placeId && x.items.get(s.item_id as string)?.hidden_at === null && x.items.has(s.item_id as string))
    .map((s) => {
      const item = x.items.get(s.item_id as string)!
      // A link to a hidden or deleted shop counts as "Any shop": the item stays reachable, and adding it never fails.
      const shopId = (s.shop_id as string) && x.shops.get(s.shop_id as string)?.hidden_at === null ? (s.shop_id as string) : null
      const other = open.find((e) => e.item_id === item.id && e.place_id !== placeId && e.status === 'to_buy')
      const last = cleared.filter((e) => e.item_id === item.id).sort((a, b) => Number(b.cleared_at) - Number(a.cleared_at))[0]
      const lastTick = last ? x.ticks.get(last.id)?.at(-1) : undefined
      const plan: PlanItem = {
        item, sourceId: s.id,
        // A waiting entry wins over one already in the basket, so tapping removes the right one.
        onThisList: [...open].filter((e) => e.item_id === item.id && e.place_id === placeId).sort((a, b) => Number(b.status === 'to_buy') - Number(a.status === 'to_buy'))[0] ?? null,
        onOtherList: other ? { placeName: str(x.places.get(other.place_id as string)?.name), entryId: other.id } : null,
        onOtherListQuantity: other ? str(other.quantity) : '',
        lastBought: last ? { at: Number(last.cleared_at), placeName: str(x.places.get(last.place_id as string)?.name), person: memberName(names, str(lastTick?.user_id) || str(last.cleared_by)) } : null,
        atHome: str(item.at_home), atHomeUpdatedAt: typeof item.at_home_updated_at === 'number' ? item.at_home_updated_at : null,
      }
      return { plan, shopId, categoryId: x.categories.has(str(item.category_id)) ? str(item.category_id) : null, order: { id: s.id, position: s.position } }
    })
  // An item linked both to a particular shop and to "any shop" shows once, under the particular shop.
  const withShop = new Set(rows.filter((r) => r.shopId).map((r) => r.plan.item.id))
  const shown = rows.filter((r) => r.shopId || !withShop.has(r.plan.item.id))
  return groupBy(shown, placeId, x, (r) => r.plan).map((g) => ({ ...g, categories: g.categories.map(({ entries, ...c }) => ({ ...c, items: entries })) }))
}

export function usePlaceList(placeId: string): PlaceListView | undefined {
  const { db, householdId } = useDataCtx()
  useMembers() // keeps the saved member list fresh; names are read inside the query so a refresh never rebuilds the screen
  return useLiveQuery(async () => loadPlaceList(db, householdId, placeId, await loadMembers(db, householdId)), [db, householdId, placeId])
}

export function usePlanList(placeId: string): PlanGroup[] | undefined {
  const { db, householdId } = useDataCtx()
  useMembers()
  return useLiveQuery(async () => loadPlanList(db, householdId, placeId, await loadMembers(db, householdId)), [db, householdId, placeId])
}
