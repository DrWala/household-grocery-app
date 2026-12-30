# Phase 3: Lists and Shopping Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The real shopping experience on top of Phase 2's sync: "I need something", planning for a place, the place list with ticking and the basket, reordering, Finish shopping, Recently bought and the 7-day automatic clear, all working offline.

**Architecture:** Three new synced tables (`entries`, `ticks`, `category_positions`) ride the existing operation, merge and sync machinery unchanged. Entries carry no order of their own: an entry is ordered by its item's `sources.position` for that place and shop (so an item "returns to its old position"), categories by `category_positions`, shops by `shops.position`. A `usePlaceList(placeId)` read model turns rows into the shop → category → entry structure every screen uses. Ticking writes a tick row and sets the entry's status in one `mutate()`. The server clears ticked entries after 7 days during sync, at most once an hour per household.

**Tech Stack:** Existing stack plus `@dnd-kit/core` and `@dnd-kit/sortable` (touch drag by handle, keyboard support; runs offline).

**Spec:** `SPEC.md` sections 3.1 to 3.6, 3.7 (hiding rule), 5, 6.1 (item 8), 6.2 (rows relevant to Phase 4 are NOT built here), 9, 10 (Phase 3). Phase 2 plan: `docs/superpowers/plans/2026-12-27-phase-2-sync-inventory.md`.

## Global Constraints

- Local first: everything runs and is tested on this computer; no Cloudflare login; never deploy. Public repo: invented names only, no secrets or personal data anywhere.
- The interface reads only from IndexedDB. Every change goes through `mutate()` (one transaction: rows plus outbox). New IDs from `newId()`; never `randomUUID` or `crypto.subtle` in client code.
- Tick targets at least 48px high; label icons with words; 375px width first; light and dark mode.
- Keep the screen awake while a list is open where `navigator.wakeLock` exists; the app must work without it (plain `http://` has none).
- Sync rules from Phase 2 stand: at most 25 operations per request, every query indexed on `(household_id, rev)` or a primary key, 10 ms CPU. Never log names, notes, codes or tokens.
- Conflict handling beyond what is listed under "Known simplifications" is Phase 4. Do not build merge prompts or "bought twice" flags here.
- Quantity is free text and may be blank. An item goes on a list only when a person puts it there; sources never add it.
- Commit each small working change with tests passing; bug fixes start with a failing test.

### Known simplifications until Phase 4 (do not fix here)
- Two people ticking one entry each write their own tick row and both set the status to `in_basket`; no "bought twice" flag yet.
- Plain last-writer-wins applies to `status`, so a later edit or removal can undo another person's tick (spec 6.2 says the tick should win).
- Duplicate entries or items created offline by two people are kept without a merge offer.

## Review Focus

1. Finishing with 10 entries and 8 ticked leaves exactly the 2 unbought, even when the list has other people's ticks, entries of other places, and entries added after the review screen opened.
2. An item tagged for NTUC and Malaysia appears only on the list that was chosen, and nothing is added to a list by planning, searching or opening an item.
3. Reorder survives: move, reload, remove the entry, add the item again and it returns to its old position; two phones moving different things keep both moves.
4. The whole trip (add, plan, tick, still-need-more, finish, put back) works offline, survives closing the browser, and nothing is lost or doubled when it syncs.
5. Hiding a place, shop or item with open entries is blocked with a clear message; entries of a hidden item or place never crash a screen.
6. The 7-day clear clears exactly the entries ticked more than 7 days ago, never an untouched or recently unticked one, and moves `rev` so other phones learn of it.

## File Structure

```
migrations/0003_entries_ticks.sql
src/shared/sync/{types,schema}.ts            + entries, ticks, category_positions specs; categoryPositionId()
src/server/sync/autoclear.ts                  7-day clear (called from the sync route)
src/worker/routes/sync.ts                     calls autoclear
src/client/db/db.ts                           version(2): three new tables
src/client/data/entries.ts                    add/edit/remove/move entry, tick/untick, still-need-more, finish, put back
src/client/data/order.ts                      reorder + move up/down for entries, categories, shops; "after last" helpers
src/client/data/placeList.ts                  usePlaceList(): shop → category → entries read model; usePlanList()
src/client/data/members.ts                    people names, cached for offline
src/client/data/guards.ts                     "cannot hide while open entries"
src/client/screens/{Lists,PlaceList,Need,Plan,Finish,Recent}.tsx   real screens (prototype copies stay under screens/prototype)
src/client/ui/{Sortable,WakeLock}.tsx          drag handle list, wake lock hook
tests/{worker,client,e2e}/
```

---

### Task 0: Spec edits and dependencies

**Files:** `SPEC.md` (local), `package.json`.

- [ ] **Step 1:** Update `SPEC.md` before code: (a) section 5, `entries` has no position of its own; entry order comes from the item's `sources.position` for that place and shop, which is what makes an item return to its old position; (b) `ticks` gets `household_id`, is created with the tick's own id and is "ended" by setting `unticked_at`; (c) add `households.last_autoclear_at`; (d) section 3.4.8 and 6.1: gentle polling decision from the owner's answer to Open Decision 1; (e) section 3.2 and 3.5: the members list is cached on the phone so names show offline.
- [ ] **Step 2:** `npx npm@11 i @dnd-kit/core @dnd-kit/sortable @dnd-kit/utilities`. Commit.

### Task 1: Tables, specs and client schema

**Files:** `migrations/0003_entries_ticks.sql`; `src/shared/sync/types.ts` (SYNCED_TABLES), `schema.ts`; `src/server/sync/rows.ts` and `pull.ts` (generic, only check); `src/client/db/db.ts`, `mutate.ts` (use a shared table list); tests `tests/worker/migrations.test.ts`, `tests/client/sync-schema.test.ts`, `tests/client/db.test.ts`.

**Produces:**
- SQL: `entries(id, household_id, item_id, place_id, shop_id DEFAULT '', quantity, note, status DEFAULT 'to_buy', added_by, cleared_at, cleared_by, clear_reason)`, `ticks(id, household_id, entry_id, user_id, bought_note, ticked_at, unticked_at)`, `category_positions(id, household_id, place_id, shop_id DEFAULT '', category_id, position)`, each with the common sync columns and a `(household_id, rev)` index; extra indexes `entries(household_id, status)` and `ticks(household_id, entry_id)`; `ALTER TABLE households ADD COLUMN last_autoclear_at INTEGER`.
- `TABLE_SPECS.entries.refs = { item_id: 'items', place_id: 'places', shop_id: 'shops' }`, `ticks.refs = { entry_id: 'entries' }`, `category_positions.refs = { place_id, shop_id, category_id }`; `status` limited to `to_buy | in_basket | cleared | removed` and `clear_reason` to `finished | auto` (new `enum` field kind in `FieldSpec`, bad value gives `bad_type`).
- `categoryPositionId(placeId, shopId: string | null, categoryId): string` (`place|shop-or-none|category`) and `validateOp` checks it like `sourceId`.
- `ticks.user_id` must equal the operation's sender (server check in `applyOps`, reject `bad_reference` otherwise) so nobody ticks as someone else.
- Dexie `version(2)` adds `entries`, `ticks`, `category_positions` (`id, household_id`), keeps everything else; `SYNCED_TABLES` is the single list used by `mutate`, `wipe*`, the engine and pull.

- [ ] **Step 1:** Failing tests: migration has the tables, common columns, indexes and `last_autoclear_at`; a unique id rule for `category_positions`; `validateOp` accepts a good entry, rejects a bad `status` and a wrong `category_positions` id; `applyOps` rejects an entry whose `item_id` is in another household and a tick whose `user_id` is not the sender, and applies a valid entry plus tick in one batch; a v1 database with waiting changes opens as v2 with the outbox intact; `wipeHousehold` clears the new tables too.
- [ ] **Step 2:** Implement. Commit.

### Task 2: Server 7-day clear

**Files:** `src/server/sync/autoclear.ts`, `src/worker/routes/sync.ts`; test `tests/worker/autoclear.test.ts`.

**Produces:** `autoClear(db, householdId, now): Promise<{ cleared: number }>`. Runs only if `households.last_autoclear_at` is null or older than 1 hour. Finds entries with `status = 'in_basket'` whose latest valid tick (`unticked_at IS NULL`) has `ticked_at < now - 7 days`; sets `status = 'cleared'`, `cleared_at = now`, `cleared_by = ''`, `clear_reason = 'auto'` using the same guarded-batch pattern as `applyOps` (one new `rev`, rows stamped with it, `ft` updated at `now`). Updates `last_autoclear_at` in the same batch. The sync route calls it before building the response.

- [ ] **Step 1:** Failing tests (use `now` arguments, plus one through the route with the test clock offset): an entry ticked 8 days ago clears, one ticked 6 days ago does not, an unticked entry with an old tick does not, an entry with two ticks where one is un-ticked uses the valid one; `rev` moves once and other phones receive the cleared rows in their next pull; running twice within an hour does nothing; household B is untouched; a quiet household with nothing to clear does not move `rev`.
- [ ] **Step 2:** Implement. Commit.

### Task 3: Entries, ticks and finish (data layer)

**Files:** `src/client/data/entries.ts`; test `tests/client/entries.test.tsx`.

**Consumes:** `DataCtx`, `upsert`, `mutate`, `positionAfter`. **Produces** (all take `ctx: DataCtx` first and return promises; every one is a single `mutate()`):
- `addEntry(ctx, { itemId, placeId, shopId: string | null, quantity: string, note?: string }): Promise<string>`. Refuses a hidden or missing item, place or shop with a `ValidationError`. Creates the item's source for that place and shop if missing, with `positionAfter` the last source in that heading (this is where "new items go at the bottom" comes from).
- `findOpenEntry(ctx, itemId, placeId): Promise<Row | undefined>`: a `to_buy` entry on that list, so callers can offer "edit instead" (spec 3.1.6); an `in_basket` one does not count.
- `editEntry(ctx, id, { quantity?, note?, shopId? })` (only changed fields are sent); `removeEntry(ctx, id)` (`status: 'removed'`).
- `tick(ctx, entryId)`: new tick row `{ entry_id, user_id, ticked_at: now, unticked_at: null, bought_note: '' }` plus entry `status: 'in_basket'`. `untick(ctx, entryId)`: sets `unticked_at` on the current user's valid tick (or, if only someone else ticked it, on theirs, as spec 3.4.4 "tapping again unticks it") and `status: 'to_buy'`.
- `setBoughtNote(ctx, entryId, note)`: on the valid tick.
- `stillNeedMore(ctx, entryId, remaining: string)`: ticks the entry and creates a new `to_buy` entry (same item, place, shop, note) with `remaining` as quantity.
- `finishShopping(ctx, { clear: string[], remove: string[], move: Array<{ id, placeId, shopId }> })`: sets `status: 'cleared'`, `cleared_at`, `cleared_by`, `clear_reason: 'finished'` for exactly the listed IDs; removes and moves the others. Only entries that are currently `in_basket` are cleared (others in the list are skipped and reported back as `skipped`). A move to a place with no source for the item creates that source.
- `putBack(ctx, entryId)`: a new `to_buy` entry copying place, shop, quantity and note (refused if the item or place is hidden).

- [ ] **Step 1:** Failing tests: `addEntry` queues the entry (and the source when new) in one transaction; hidden item refused; tick creates tick plus status in one transaction and untick reverses it; tick then untick then tick leaves one valid tick; `stillNeedMore` gives a ticked entry and a new open one; `finishShopping` with 10 entries (8 `in_basket`, 2 `to_buy`) clears exactly the 8 listed and leaves the 2 (Review Focus 1), leaves in-basket entries not listed, and never touches entries of another place; a listed entry that is not `in_basket` is skipped; `putBack` copies place, shop, quantity and note.
- [ ] **Step 2:** Implement. Commit.

### Task 4: Ordering and the place-list read model

**Files:** `src/client/data/order.ts`, `placeList.ts`, `members.ts`; test `tests/client/placeList.test.tsx`, `tests/client/order.test.tsx`.

**Produces:**
- `usePlaceList(placeId): { toBuy: ShopGroup[]; basket: BasketEntry[]; progress: { done: number; total: number } }` where `ShopGroup = { shopId: string | null; shopName: string; shopNote: string; categories: Array<{ categoryId: string | null; name: string; entries: EntryView[] }> }` and `EntryView = { entry: Row; item: Row; quantity; note; itemNote; tickedBy?: string; lastBought?: ... }`. Rules from spec 3.4: unticked first; hide the category heading when its shop has one category; hide shop headings when the place has no shops; "Any shop" group for entries without a shop; entries of hidden items still show (greyed) so nothing disappears while open; basket sorted by tick time with the ticker's name.
- `usePlanList(placeId, atHome: boolean)`: every non-hidden item with a source at the place, grouped like above, each marked `onThisList`, `onOtherList: { placeName } | null`, `lastBought: { date, placeName, person } | null` (latest valid tick on a cleared entry) and `atHome`/`atHomeUpdatedAt`.
- Order helpers: `moveEntry(ctx, placeId, shopId, entryItemId, toIndex | 'up' | 'down')` updates only the item's `sources.position` (fractional between neighbours via `positionBetween(a?, b?)`); `moveCategory(ctx, placeId, shopId, categoryId, …)` upserts `category_positions` with `categoryPositionId`; `moveShop(ctx, shopId, …)` updates `shops.position`. `positionBetween(a, b)` returns a key strictly between (both optional) and stays under 64 characters for 1,000 repeated inserts at the same spot, with a rebalance helper when it would exceed that.
- `useMembers()`: names of everyone in the household. Fetched from `GET /api/households/:hid/members` after a successful sync (at most once per open and per return to the foreground), stored in `meta` under `members:<householdId>`, and read from there so names show offline. A name that is not known shows "Someone".

- [ ] **Step 1:** Failing tests: grouping hides headings exactly per 3.4.1; progress reads "8 of 10"; an item on NTUC and Malaysia only appears in the list that has its entry (Review Focus 2) and the plan view labels it "on Malaysia list"; `positionBetween` ordering and length bound; moving up/down swaps visible order by changing one row; remove the entry, add the item again and it returns to the old place (Review Focus 3); two phones moving different entries keep both moves (apply both op sets through `applyOp` in both orders); names come from cache with the network down.
- [ ] **Step 2:** Implement. Commit.

### Task 5: Place list screen (shopping)

**Files:** `src/client/screens/PlaceList.tsx`, `src/client/ui/WakeLock.tsx`, `src/client/ui/Sortable.tsx`; route `#/place/:id` in `App.tsx`; test `tests/client/placeList-screen.test.tsx`.

**Produces:** the shopping view of spec 3.4: headings, shop note beside the shop name, quantity, entry note and item note visible without opening; a 48px tick target that works instantly; "In the basket" at the bottom, crossed out with the ticker's name; "8 of 10" progress; an entry menu (edit quantity and note, move to another shop, remove, "Still need more", "Add what you bought"); buttons Plan, "I need something" and "Finish shopping"; `useWakeLock()` that requests `navigator.wakeLock` while the screen is visible and does nothing when it is missing; `Sortable` list with a drag handle (dnd-kit pointer and touch sensors on the handle only, so scrolling never moves anything) and visible "Move up" and "Move down" buttons for entries within a heading, categories within a shop and shops within a place, wired to Task 4's helpers.

- [ ] **Step 1:** Failing tests: tapping a row ticks it and moves it to the basket with the ticker's name, tapping again unticks; progress text; shop headings hidden for a place with no shops and category heading hidden when only one; "Move down" changes the order and persists; wake lock requested on mount and released on unmount, and absence of the API does not throw; the tick button has a computed minimum height of 48px (CSS class test); screen reads nothing from the network (fetch stub throws).
- [ ] **Step 2:** Implement. Commit.

### Task 6: "I need something"

**Files:** `src/client/screens/Need.tsx`; test `tests/client/need.test.tsx`.

**Produces:** spec 3.2: forgiving search (shared `fuzzyFilter`) over the inventory; opened from a place, that place's items first with a switch "Search all items"; with no text, the place's items A to Z; the item's places shown (one preselected, several none); one or more places selected with a quantity each; "already on NTUC list" with "Move it here" when the item is open elsewhere; the same-list duplicate offers "Edit that entry"; if nothing matches, "Create `<text>`" on the same screen with name, place, optional shop and category, creating the item, its source and its entry in one `mutate()`.

- [ ] **Step 1:** Failing tests: search "mlik" finds Milk powder; place-scoped results come first and the switch widens them; a single-place item is preselected, a multi-place item is not; selecting two places with quantities creates two entries (Review Focus 2: and nothing else); already-on-another-list message and move; same-list duplicate offers edit instead of adding; create-new produces item, source and entry together; blank quantity allowed.
- [ ] **Step 2:** Implement. Commit.

### Task 7: Plan screen

**Files:** `src/client/screens/Plan.tsx`; test `tests/client/plan.test.tsx`.

**Produces:** spec 3.3: every non-hidden item with a source at the place, grouped by shop then category; unselected by default; tapping adds it and focuses its quantity box; items on this list show their quantity and can be removed by tapping again; items on another list say which; "last bought (date, place, person)" hint; when the place has "At home quantity" on, a free-text box per item with "updated 3 days ago" (stored on the item, nothing calculated).

- [ ] **Step 1:** Failing tests: opening the plan adds nothing; tapping adds an entry and focuses its quantity box; existing quantity shown; "on Malaysia list" shown for the other list; last-bought hint from a cleared entry; at-home box only when enabled and it saves `at_home` and `at_home_updated_at`; hidden items absent.
- [ ] **Step 2:** Implement. Commit.

### Task 8: Finish shopping and Recently bought

**Files:** `src/client/screens/Finish.tsx`, `Recent.tsx`; test `tests/client/finish.test.tsx`.

**Produces:** spec 3.5: two groups, "Bought" and "Not bought"; the person's own ticks preselected; other people's ticks shown separately as "ticked by Dad, 10 min ago" and not preselected; confirming calls `finishShopping` with exactly the selected IDs; each unbought entry can be removed or moved to another place from this screen; anyone can finish. Recently bought: cleared entries of the last 60 days including automatic clears, newest first, with "Put back on list" and who/when.

- [ ] **Step 1:** Failing tests: Review Focus 1 end to end in the UI (10 entries, 8 ticked, confirm, 2 left); other people's ticks are listed separately and unselected; deselecting one leaves it in the basket; an entry ticked by someone after the screen opened is not cleared; moving an unbought entry to another place; Recently bought lists a finished and an auto-cleared entry, hides one cleared 61 days ago; put back creates an open entry with the same place, shop, quantity and note.
- [ ] **Step 2:** Implement. Commit.

### Task 9: Lists home, hiding guard and small Phase 2 follow-ups

**Files:** `src/client/screens/Lists.tsx`, `src/client/data/guards.ts`, `Settings.tsx`, `Inventory.tsx`, `App.tsx` routes; tests `tests/client/lists-home.test.tsx`, `tests/client/guards.test.tsx`.

**Produces:** the Lists home with each place's "N to buy" (and "in basket"), links to the place list and a prominent "I need something" button (the Phase 2 note about the prototype comes out; the `#/proto` link stays small); `canHide(ctx, kind, id): Promise<{ ok: true } | { ok: false; openEntries: number; message: string }>` used by `hidePlace`, `hideShop` and `hideItem`, refusing with "3 items are still on this list. Move or remove them first." and offering "Remove them from the list" for an item; Settings gets rename for places, shops and categories and hide for shops (functions exist from Phase 2); Inventory gets a confirmation before hiding an item and an "unhide" list.

- [ ] **Step 1:** Failing tests: counts per place update as entries are added, ticked and cleared; hiding a place or item with open entries is refused with the message and nothing changes (Review Focus 5); with no open entries hiding works; an entry whose item is hidden still renders; rename place/shop/category from Settings; hide asks for confirmation.
- [ ] **Step 2:** Implement. Commit.

### Task 10: Gentle polling (if approved, Open Decision 1)

**Files:** `src/client/sync/triggers.ts`, `engine.ts`; test `tests/client/polling.test.ts`.

**Produces:** while a place list (or the Lists home) is on screen, the page is visible and the phone is online: one sync after 30 s, then every 30 s while other people's changes keep arriving, doubling up to 5 minutes when nothing comes back, back to 30 s after any change. Never while hidden, offline or on other screens; `visibilitychange` to hidden clears the timer. `engine.setPolling(on: boolean)` is called by the place list and Lists screens on mount and unmount.

- [ ] **Step 1:** Failing tests (fake timers): intervals 30 s, 60 s, 120 s, 240 s, 300 s, 300 s when nothing changes; a pulled row resets to 30 s; hidden page stops all timers (`vi.getTimerCount() === 0`); offline stops them; leaving the screen stops them; an in-flight sync is never doubled; a minute with polling off sends nothing.
- [ ] **Step 2:** Implement. Commit.

### Task 11: End-to-end checks and docs

**Files:** `tests/e2e/shopping.spec.ts`; `README.md`, `CLAUDE.md`.

- [ ] **Step 1:** Two profiles in the same household. One builds NTUC and Malaysia places and an item tagged for both, then adds it only to Malaysia: the NTUC list stays empty on both profiles.
- [ ] **Step 2:** 10 items on NTUC, 8 ticked, Finish: exactly the 2 unbought remain on both profiles after sync.
- [ ] **Step 3:** A whole shopping trip offline (add, plan, tick, still need more, finish, put back), browser closed and reopened mid-way, then online: both profiles agree, no duplicates.
- [ ] **Step 4:** Reorder: move an item up, reload, remove it, add it again and it is back in position on both profiles.
- [ ] **Step 5:** Test clock +8 days, sync: the ticked entry is cleared with reason auto and appears in Recently bought.
- [ ] **Step 6:** README: how to run a practice shop with two profiles; mark the iPhone practice shop (about 20 items, two phones, one-handed ticking, dragging) as a manual item for the home trial. Run the whole gate stages (lint, `tsc -b`, `npm test`, `npm run test:e2e`, production build). Commit.

---

## Open Decisions for the Owner

1. **Gentle polling (Task 10).** Add it now, or leave it out and rely on pull-to-refresh? The proposal: only while a list screen is open and visible, starting at 30 seconds and backing off to 5 minutes when nothing changes, never while hidden or offline. Cost: about 5 database queries and one request per poll; 100,000 requests a day is far above a family's use.
2. **Drag library.** `@dnd-kit` (touch by handle, keyboard, works offline), about 15 KB. Alternative is hand-written pointer events, which is more work and harder to get right on iPhone.
3. **Order lives on the item's source.** An entry has no position; the item's source position for that place and shop does. Side effect: reordering a list also reorders that item in the Plan screen and everywhere else it shows for that place. This is what makes "an item returns to its old position".
4. **Simplifications until Phase 4** (listed above): two people ticking, edits vs ticks and duplicate offers stay basic. OK?
5. **Names for ticks** come from a cached members list refreshed when you are online; a name not yet cached shows "Someone".
6. **Folding in Phase 2 follow-ups** (Task 9): rename places/shops/categories, hide shops, confirm and undo for hiding items. OK to include?
7. **Practice shop with two real phones** (spec "done when") stays a manual check for your home trial; automated two-profile browser tests stand in for it.
8. **Spec edits** in Task 0 first.

## Self-Review

- **Coverage:** 3.1 (Tasks 3, 6), 3.2 (6), 3.3 (7), 3.4 (4, 5), 3.5 (3, 8), 3.6 (4, 5), hiding rule (9), 6.1.8 auto-clear (2), screens 1 to 5 (5 to 9). Every Phase 3 "done when" has a task: 10 items and 8 ticks (3, 8, 11), NTUC and Malaysia only (4, 6, 11), reorder (4, 11), offline trip (11), practice shop (manual, decision 7).
- **Names:** `addEntry`, `tick`, `untick`, `stillNeedMore`, `finishShopping`, `putBack`, `usePlaceList`, `usePlanList`, `positionBetween`, `categoryPositionId`, `autoClear`, `canHide` are used identically across tasks.
- **Proportion:** signatures, behaviour and tests; no bodies.
