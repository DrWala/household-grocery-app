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

const norm = (x: string) => x.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9 ]/g, ' ')

function editDistance(a: string, b: string): number {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)])
  for (let j = 1; j <= b.length; j++) dp[0][j] = j
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
    {
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) dp[i][j] = Math.min(dp[i][j], dp[i - 2][j - 2] + 1)
    }
  return dp[a.length][b.length]
}

/** Score how well a name matches a search (higher is better, 0 means no match). Forgives typos and partial words. */
export function fuzzyScore(name: string, query: string): number {
  const n = norm(name)
  const words = n.split(' ').filter(Boolean)
  const tokens = norm(query).split(' ').filter(Boolean)
  if (!tokens.length) return 1
  let total = 0
  for (const t of tokens) {
    let best = 0
    if (n.startsWith(t)) best = 100
    else if (words.some((w) => w.startsWith(t))) best = 90
    else if (n.includes(t)) best = 70
    else {
      const tol = t.length <= 3 ? 0 : t.length <= 6 ? 1 : 2
      if (tol) for (const w of words) {
        const d = Math.min(editDistance(t, w), editDistance(t, w.slice(0, t.length)))
        if (d <= tol) best = Math.max(best, 60 - d * 10)
      }
      if (!best && t.length >= 3) {
        let i = 0
        for (const c of n) if (c === t[i]) i++
        if (i === t.length) best = 30
      }
    }
    if (!best) return 0
    total += best
  }
  return total / tokens.length
}

export function fuzzyFilter<T>(rows: T[], nameOf: (r: T) => string, query: string): T[] {
  if (!query.trim()) return rows
  return rows
    .map((r) => ({ r, s: fuzzyScore(nameOf(r), query) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s)
    .map((x) => x.r)
}
