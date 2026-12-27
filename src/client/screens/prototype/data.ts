import type { Entry, HData, Item, Person, Source, State } from './types'

// All people, items and notes are invented. Place and shop names are the owner's own (approved for the prototype).
const MIN = 60_000
const DAY = 24 * 60 * MIN
const now = Date.now()

export const people: Person[] = [
  { id: 'u1', name: 'Sam' },
  { id: 'u2', name: 'Dad' },
  { id: 'u3', name: 'Mum' },
]

const cats = [
  ['c-food', 'Food'], ['c-dairy', 'Dairy'], ['c-spice', 'Spices'], ['c-lentil', 'Lentils and rice'],
  ['c-snack', 'Snacks'], ['c-toilet', 'Toiletries'], ['c-house', 'Household'], ['c-health', 'Health'],
].map(([id, name]) => ({ id, name }))

type Row = [id: string, name: string, cat: string, note: string, sources: Array<[string, string?]>]
const rows: Row[] = [
  ['i1', 'Milk powder', 'c-dairy', 'Brand with the blue tin', [['p-ntuc'], ['p-my']]],
  ['i2', 'Eggs', 'c-dairy', '', [['p-ntuc']]],
  ['i3', 'Butter', 'c-dairy', 'Salted', [['p-ntuc']]],
  ['i4', 'Sugar', 'c-food', '', [['p-ntuc'], ['p-avi']]],
  ['i5', 'Cooking oil', 'c-food', '', [['p-ntuc']]],
  ['i6', 'Bread', 'c-food', 'Wholemeal', [['p-ntuc']]],
  ['i7', 'Dish soap', 'c-house', '', [['p-ntuc'], ['p-my', 's-giant']]],
  ['i8', 'Toilet paper', 'c-house', '', [['p-ntuc']]],
  ['i9', 'Toothpaste', 'c-toilet', '', [['p-ntuc'], ['p-my', 's-watsons']]],
  ['i10', 'Shampoo', 'c-toilet', 'Anti-dandruff', [['p-ntuc'], ['p-my', 's-watsons']]],
  ['i11', 'Basmati rice', 'c-lentil', '5 kg bag is best', [['p-avi'], ['p-in', 's-dmart']]],
  ['i12', 'Toor dal', 'c-lentil', '', [['p-avi'], ['p-in', 's-dmart']]],
  ['i13', 'Moong dal', 'c-lentil', '', [['p-avi']]],
  ['i14', 'Chickpeas', 'c-lentil', '', [['p-avi']]],
  ['i15', 'Turmeric powder', 'c-spice', '', [['p-avi'], ['p-in', 's-dmart']]],
  ['i16', 'Cumin seeds', 'c-spice', '', [['p-avi'], ['p-in', 's-dmart']]],
  ['i17', 'Garam masala', 'c-spice', '', [['p-avi'], ['p-in', 's-dmart']]],
  ['i18', 'Mustard seeds', 'c-spice', '', [['p-avi']]],
  ['i19', 'Ghee', 'c-dairy', '', [['p-avi'], ['p-in', 's-dmart']]],
  ['i20', 'Papad', 'c-snack', '', [['p-avi'], ['p-in', 's-dmart']]],
  ['i21', 'Assam tea', 'c-food', 'Loose leaf', [['p-my', 's-giant'], ['p-in', 's-dmart']]],
  ['i22', 'Biscuits', 'c-snack', '', [['p-my', 's-giant'], ['p-ntuc']]],
  ['i23', 'Instant noodles', 'c-food', '', [['p-my', 's-giant'], ['p-my', 's-99']]],
  ['i24', 'Kopi packets', 'c-food', '', [['p-my', 's-99']]],
  ['i25', 'Cooking chocolate', 'c-food', '', [['p-my', 's-99']]],
  ['i26', 'Vitamin C', 'c-health', '', [['p-my', 's-watsons'], ['p-in', 's-medplus']]],
  ['i27', 'Pain relief gel', 'c-health', '', [['p-in', 's-medplus']]],
  ['i28', 'Cough syrup', 'c-health', 'Only the sugar-free one', [['p-in', 's-medplus']]],
  ['i29', 'Sunscreen', 'c-toilet', 'SPF 50', [['p-my', 's-watsons']]],
  ['i30', 'Cotton wool', 'c-health', '', [['p-in', 's-medplus'], ['p-my', 's-watsons']]],
  ['i31', 'Pickles', 'c-snack', '', [['p-in', 's-dmart']]],
  ['i32', 'Namkeen mix', 'c-snack', '', [['p-in', 's-dmart'], ['p-avi']]],
]

const items: Item[] = rows.map(([id, name, categoryId, note]) => ({
  id, name, categoryId, note, atHome: '', atHomeUpdated: null,
}))
for (const [id, text, ago] of [['i11', '2 bags', 12], ['i15', 'half a jar', 30], ['i19', '1 tin', 3]] as const) {
  const it = items.find((i) => i.id === id)!
  it.atHome = text
  it.atHomeUpdated = now - ago * DAY
}
const sources: Source[] = rows.flatMap(([id, , , , src]) =>
  src.map(([p, s]) => ({ itemId: id, placeId: p, shopId: s ?? null })),
)

let n = 0
const e = (
  itemId: string, placeId: string, shopId: string | null, quantity: string,
  extra: Partial<Entry> = {},
): Entry => ({
  id: `e${++n}`, itemId, placeId, shopId, quantity, note: '', status: 'to_buy', addedBy: 'u3', ...extra,
})
const tickedBy = (who: string, minsAgo: number): Partial<Entry> => ({
  status: 'in_basket', tickedBy: who, tickedAt: now - minsAgo * MIN,
})
const done = (who: string, daysAgo: number): Partial<Entry> => ({
  status: 'cleared', clearedBy: who, clearedAt: now - daysAgo * DAY, tickedBy: who, tickedAt: now - daysAgo * DAY,
})

const entries: Entry[] = [
  e('i1', 'p-ntuc', null, '2 tins'),
  e('i2', 'p-ntuc', null, '1 tray'),
  e('i3', 'p-ntuc', null, ''),
  e('i4', 'p-ntuc', null, '', { note: 'Only if needed to hit min spend' }),
  e('i6', 'p-ntuc', null, '2 loaves', tickedBy('u2', 10)),
  e('i7', 'p-ntuc', null, '', tickedBy('u1', 4)),
  e('i8', 'p-ntuc', null, '1 pack of 12', tickedBy('u1', 3)),
  e('i9', 'p-ntuc', null, '2'),
  e('i10', 'p-ntuc', null, ''),
  e('i5', 'p-ntuc', null, '1 bottle'),
  e('i11', 'p-avi', null, '10 kg'),
  e('i12', 'p-avi', null, '2 kg'),
  e('i17', 'p-avi', null, '2 packets'),
  e('i20', 'p-avi', null, ''),
  e('i26', 'p-my', 's-watsons', '2 bottles'),
  e('i29', 'p-my', 's-watsons', ''),
  e('i23', 'p-my', 's-giant', '1 carton'),
  e('i27', 'p-in', 's-medplus', '3 tubes'),
  e('i31', 'p-in', 's-dmart', '2 jars'),
  // history for "last bought" and "Recently bought"
  e('i1', 'p-ntuc', null, '2 tins', done('u2', 9)),
  e('i2', 'p-ntuc', null, '1 tray', done('u2', 9)),
  e('i11', 'p-avi', null, '5 kg', done('u3', 20)),
  e('i21', 'p-my', 's-giant', '4 boxes', done('u1', 34)),
  e('i26', 'p-my', 's-watsons', '1 bottle', done('u1', 34)),
  e('i15', 'p-in', 's-dmart', '3 packs', done('u3', 52)),
]

const home: HData = {
  name: 'Our home',
  categories: cats,
  places: [
    { id: 'p-ntuc', name: 'NTUC', showAtHome: false, shops: [] },
    { id: 'p-avi', name: 'Avighna', showAtHome: false, shops: [] },
    {
      id: 'p-in', name: 'India', showAtHome: true,
      shops: [
        { id: 's-dmart', name: 'D Mart', note: "Use UOB Lady's card" },
        { id: 's-medplus', name: 'Medplus', note: '' },
      ],
    },
    {
      id: 'p-my', name: 'Malaysia Groceries', showAtHome: false,
      shops: [
        { id: 's-giant', name: 'Giant', note: '' },
        { id: 's-watsons', name: 'Watsons', note: 'Check for member prices' },
        { id: 's-99', name: '99 Speedmart', note: '' },
      ],
    },
  ],
  items, sources, entries,
}

const flat: HData = {
  name: 'Weekend flat',
  categories: [{ id: 'c-food', name: 'Food' }, { id: 'c-house', name: 'Household' }],
  places: [{ id: 'f-shop', name: 'Corner shop', showAtHome: false, shops: [] }],
  items: [
    { id: 'f1', name: 'Coffee beans', categoryId: 'c-food', note: '', atHome: '', atHomeUpdated: null },
    { id: 'f2', name: 'Bin bags', categoryId: 'c-house', note: '', atHome: '', atHomeUpdated: null },
  ],
  sources: [
    { itemId: 'f1', placeId: 'f-shop', shopId: null },
    { itemId: 'f2', placeId: 'f-shop', shopId: null },
  ],
  entries: [{ id: 'fe1', itemId: 'f1', placeId: 'f-shop', shopId: null, quantity: '1 bag', note: '', status: 'to_buy', addedBy: 'u1' }],
}

export const initialState = (): State => ({
  hid: 'h1', me: 'u1', people, hs: { h1: home, h2: flat },
})
