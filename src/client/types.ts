export type Person = { id: string; name: string }
export type Shop = { id: string; name: string; note: string }
export type Place = { id: string; name: string; showAtHome: boolean; shops: Shop[] }
export type Category = { id: string; name: string }
export type Item = {
  id: string
  name: string
  categoryId: string | null
  note: string
  atHome: string
  atHomeUpdated: number | null
}
export type Source = { itemId: string; placeId: string; shopId: string | null }
export type Status = 'to_buy' | 'in_basket' | 'cleared' | 'removed'
export type Entry = {
  id: string
  itemId: string
  placeId: string
  shopId: string | null
  quantity: string
  note: string
  status: Status
  addedBy: string
  tickedBy?: string
  tickedAt?: number
  boughtNote?: string
  clearedAt?: number
  clearedBy?: string
}
export type HData = {
  name: string
  places: Place[]
  categories: Category[]
  items: Item[]
  sources: Source[]
  entries: Entry[]
}
export type State = { hid: string; me: string; people: Person[]; hs: Record<string, HData> }
