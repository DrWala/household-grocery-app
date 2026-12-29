import { createContext, useContext, useMemo, useReducer, type ReactNode } from 'react'
import { initialState } from './data'
import type { Entry, HData, Item, State } from './types'

let seq = 1000
export const uid = (p: string) => `${p}${++seq}`

type Act =
  | { t: 'household'; hid: string }
  | { t: 'addEntry'; itemId: string; placeId: string; shopId: string | null; quantity: string; note?: string }
  | { t: 'editEntry'; id: string; patch: Partial<Entry> }
  | { t: 'tick'; id: string }
  | { t: 'moreNeeded'; id: string; remaining: string }
  | { t: 'remove'; id: string }
  | { t: 'move'; id: string; placeId: string; shopId: string | null }
  | { t: 'shift'; id: string; dir: -1 | 1 }
  | { t: 'finish'; clear: string[]; remove: string[]; move: Array<{ id: string; placeId: string }> }
  | { t: 'putBack'; id: string }
  | { t: 'newItem'; item: Item; placeId: string; shopId: string | null }
  | { t: 'editItem'; id: string; patch: Partial<Item> }
  | { t: 'toggleSource'; itemId: string; placeId: string; shopId: string | null }
  | { t: 'addPlace'; name: string }
  | { t: 'editPlace'; id: string; showAtHome: boolean }
  | { t: 'addShop'; placeId: string; name: string; note: string }
  | { t: 'addCategory'; name: string }

function reduce(s: State, a: Act): State {
  if (a.t === 'household') return { ...s, hid: a.hid }
  const d = s.hs[s.hid]
  const now = Date.now()
  const setE = (f: (e: Entry[]) => Entry[]): HData => ({ ...d, entries: f(d.entries) })
  const mapE = (id: string, f: (e: Entry) => Entry) => setE((es) => es.map((e) => (e.id === id ? f(e) : e)))
  let nd: HData = d
  switch (a.t) {
    case 'addEntry':
      nd = setE((es) => [...es, {
        id: uid('e'), itemId: a.itemId, placeId: a.placeId, shopId: a.shopId, quantity: a.quantity,
        note: a.note ?? '', status: 'to_buy', addedBy: s.me,
      }])
      break
    case 'editEntry': nd = mapE(a.id, (e) => ({ ...e, ...a.patch })); break
    case 'tick':
      nd = mapE(a.id, (e) =>
        e.status === 'to_buy'
          ? { ...e, status: 'in_basket', tickedBy: s.me, tickedAt: now }
          : { ...e, status: 'to_buy', tickedBy: undefined, tickedAt: undefined, boughtNote: undefined })
      break
    case 'moreNeeded': {
      const src = d.entries.find((e) => e.id === a.id)!
      nd = setE((es) => [
        ...es.map((e) => (e.id === a.id ? { ...e, status: 'in_basket' as const, tickedBy: s.me, tickedAt: now } : e)),
        { ...src, id: uid('e'), quantity: a.remaining, status: 'to_buy', tickedBy: undefined, tickedAt: undefined, boughtNote: undefined, addedBy: s.me },
      ])
      break
    }
    case 'remove': nd = mapE(a.id, (e) => ({ ...e, status: 'removed' })); break
    case 'move': nd = mapE(a.id, (e) => ({ ...e, placeId: a.placeId, shopId: a.shopId })); break
    case 'shift': {
      const es = [...d.entries]
      const i = es.findIndex((e) => e.id === a.id)
      const me = es[i]
      let j = i + a.dir
      while (j >= 0 && j < es.length && !(es[j].placeId === me.placeId && es[j].shopId === me.shopId && es[j].status === me.status)) j += a.dir
      if (j < 0 || j >= es.length) return s
      ;[es[i], es[j]] = [es[j], es[i]]
      nd = { ...d, entries: es }
      break
    }
    case 'finish':
      nd = setE((es) => es.map((e) => {
        if (a.clear.includes(e.id)) return { ...e, status: 'cleared', clearedAt: now, clearedBy: s.me }
        if (a.remove.includes(e.id)) return { ...e, status: 'removed' }
        const mv = a.move.find((m) => m.id === e.id)
        return mv ? { ...e, placeId: mv.placeId, shopId: null } : e
      }))
      break
    case 'putBack': {
      const src = d.entries.find((e) => e.id === a.id)!
      nd = setE((es) => [...es, {
        ...src, id: uid('e'), status: 'to_buy', addedBy: s.me,
        tickedBy: undefined, tickedAt: undefined, boughtNote: undefined, clearedAt: undefined, clearedBy: undefined,
      }])
      break
    }
    case 'newItem':
      nd = {
        ...d, items: [...d.items, a.item],
        sources: [...d.sources, { itemId: a.item.id, placeId: a.placeId, shopId: a.shopId }],
      }
      break
    case 'editItem': nd = { ...d, items: d.items.map((i) => (i.id === a.id ? { ...i, ...a.patch } : i)) }; break
    case 'toggleSource': {
      const has = d.sources.some((x) => x.itemId === a.itemId && x.placeId === a.placeId)
      nd = {
        ...d,
        sources: has
          ? d.sources.filter((x) => !(x.itemId === a.itemId && x.placeId === a.placeId))
          : [...d.sources, { itemId: a.itemId, placeId: a.placeId, shopId: a.shopId }],
      }
      break
    }
    case 'addPlace': nd = { ...d, places: [...d.places, { id: uid('p'), name: a.name, showAtHome: false, shops: [] }] }; break
    case 'editPlace': nd = { ...d, places: d.places.map((p) => (p.id === a.id ? { ...p, showAtHome: a.showAtHome } : p)) }; break
    case 'addShop':
      nd = { ...d, places: d.places.map((p) => p.id === a.placeId ? { ...p, shops: [...p.shops, { id: uid('s'), name: a.name, note: a.note }] } : p) }
      break
    case 'addCategory': nd = { ...d, categories: [...d.categories, { id: uid('c'), name: a.name }] }; break
  }
  return { ...s, hs: { ...s.hs, [s.hid]: nd } }
}

type Ctx = { s: State; d: HData; go: (a: Act) => void; nameOf: (id?: string) => string }
const C = createContext<Ctx>(null!)
export const useApp = () => useContext(C)

export function AppProvider({ children }: { children: ReactNode }) {
  const [s, go] = useReducer(reduce, undefined, initialState)
  const v = useMemo<Ctx>(() => ({
    s, d: s.hs[s.hid], go,
    nameOf: (id) => (id === s.me ? 'you' : s.people.find((p) => p.id === id)?.name ?? 'someone'),
  }), [s])
  return <C.Provider value={v}>{children}</C.Provider>
}
