import type { Category, Entry, HData, Place } from './types'

export function ago(ts?: number): string {
  if (!ts) return ''
  const m = Math.max(0, Math.round((Date.now() - ts) / 60_000))
  if (m < 1) return 'just now'
  if (m < 60) return `${m} min ago`
  const h = Math.round(m / 60)
  if (h < 24) return `${h} hour${h > 1 ? 's' : ''} ago`
  const d = Math.round(h / 24)
  return `${d} day${d > 1 ? 's' : ''} ago`
}

export const dateStr = (ts: number) =>
  new Date(ts).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })

export type Group = { shopId: string | null; shopName: string; shopNote: string; cats: Array<{ cat: string; entries: Entry[] }> }

/** Group rows by shop then category. Row order inside a heading is the order given. */
export function groupBy<T extends { shopId: string | null; categoryId: string | null }>(
  rows: T[], place: Place, categories: Category[],
): Array<{ shopId: string | null; shopName: string; shopNote: string; cats: Array<{ cat: string; rows: T[] }> }> {
  const catName = (id: string | null) => categories.find((c) => c.id === id)?.name ?? 'Other'
  const shopKeys: Array<string | null> = place.shops.length ? [null, ...place.shops.map((s) => s.id)] : [null]
  return shopKeys
    .map((sid) => {
      const inShop = rows.filter((r) => (place.shops.length ? r.shopId === sid : true))
      const names: string[] = []
      for (const r of inShop) if (!names.includes(catName(r.categoryId))) names.push(catName(r.categoryId))
      const shop = place.shops.find((s) => s.id === sid)
      return {
        shopId: sid,
        shopName: shop?.name ?? 'Any shop',
        shopNote: shop?.note ?? '',
        cats: names.map((cat) => ({ cat, rows: inShop.filter((r) => catName(r.categoryId) === cat) })),
      }
    })
    .filter((g) => g.cats.length)
}

export function lastBought(d: HData, itemId: string) {
  const done = d.entries
    .filter((e) => e.itemId === itemId && e.status === 'cleared' && e.clearedAt)
    .sort((a, b) => b.clearedAt! - a.clearedAt!)
  return done[0]
}

export const itemOf = (d: HData, id: string) => d.items.find((i) => i.id === id)!
export const placeOf = (d: HData, id: string) => d.places.find((p) => p.id === id)!

export { fuzzyScore, fuzzyFilter } from '../../../shared/fuzzy'
