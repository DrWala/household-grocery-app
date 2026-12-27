# Phase 2: Sync, Places and Inventory Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Everything a person changes is written to IndexedDB first, queued, and synced through one `POST /api/sync`. On top of that: app updates (normal and required), diagnostics and logs, and real places, shops, categories, items and sources.

**Architecture:** The UI reads only from Dexie tables. Every change is one transaction that updates local rows and appends operations to an outbox. A sync engine sends queued operations in order with the last seen `rev`; the server applies them with field-level last-writer-wins, records applied operation IDs, and returns all rows changed since that `rev`. One pure merge function in `src/shared/sync/` is used by both client (optimistic apply) and server, so they cannot disagree. The Phase 0 shopping screens stay as a labelled prototype until Phase 3.

**Tech Stack:** Existing stack plus Dexie, `dexie-react-hooks`, `fake-indexeddb` (tests).

**Spec:** `SPEC.md` sections 3.7, 4.5, 4.6, 5, 6, 8 (backup excluded), 9, 10 (Phase 2). Phase 1 plan: `docs/superpowers/plans/2026-12-27-phase-1-foundation-login.md`.

## Global Constraints

- Local first: everything runs and is tested on this computer; no Cloudflare login. Deploy only through the Phase 1 gate and only after approval.
- Build sync first. No screen reads from the network. The interface reads only from IndexedDB.
- Every change: one IndexedDB transaction that writes local rows and appends to the outbox.
- IDs are UUIDs made on the client with `newId()` (never `randomUUID`/`crypto.subtle` in client code; plain `http://` phones lack them). Sources use deterministic IDs built from their keys.
- Synced tables carry `household_id, rev, updated_at, updated_by, deleted_at` and are indexed on `(household_id, rev)`; every sync query must use an index.
- Operations carry a format version (`v: 1`). The server keeps converting older formats. Operations from old builds are always accepted.
- Applying operations and raising the household `rev` happen in one D1 batch. Retrying an operation is safe.
- Free plan: 10 ms CPU per request, assume 50 D1 queries per invocation, so a sync request carries at most 25 operations and the client loops for more. A sync with nothing to send or fetch costs one indexed read.
- Sync on open, on returning to the foreground, on reconnecting, and after a change, and when the person pulls down to refresh (or taps Sync now). There is no timed polling (owner decision). Never promise syncing while the app is closed.
- Never log item names, notes, codes, tokens or cookies. Logging never blocks or fails a sync.
- Server keeps 30 days of logs and limits what each device can send per day.
- A rejected operation leaves the outbox, is explained in plain words, and never blocks later operations.
- Signed out or removed: the app deletes that household's local data (and its waiting operations) the next time it connects.
- Public repo: no secrets or personal data. Commit each small working change with tests passing; bug fixes start with a failing test.

## Review Focus

1. The same operation arriving twice, or after a later edit of the same field, must leave one correct row and not move `rev` the second time.
2. Two people editing the same field, and different fields, of the same row while offline: latest edit wins per field, nothing else lost; a future client timestamp cannot beat the server's clock.
3. An operation naming another household's row, or a place/shop/category that does not exist, is rejected without touching data and without blocking later operations.
4. Waiting changes survive closing the browser, a reload mid-sync, and an IndexedDB schema upgrade.
5. A person removed or signed out while offline with waiting changes: on reconnect their local data is deleted and the app returns to code entry, with no crash and no retry loop.

## File Structure

```
migrations/0002_synced_tables.sql
src/shared/sync/{types,schema,merge,protocol}.ts      ops, table specs, deterministic ids, LWW merge, request/response types
src/server/sync/{apply,pull,config}.ts                 apply batch (optimistic guard), changes since rev, minimum build
src/server/logs.ts                                      record, retention, per-device limit
src/worker/routes/{sync,logs}.ts
src/client/db/{db,outbox,mutate}.ts                    Dexie schema (versioned), outbox, mutate()
src/client/sync/{engine,status,triggers}.ts            push/pull, backoff, rebase, wipe, status
src/client/update/{updater,UpdateScreens}.tsx          waiting-worker prompt, required-update screens
src/client/diagnostics/{events,capture,report}.ts      last 200 events, error capture, send report
src/client/data/{places,items,categories}.ts           typed mutations + live-query hooks
src/client/screens/                                    Lists (real places), Inventory, Settings, Diagnostics (real); prototype moves to screens/prototype/
admin/                                                  logs page, minimum-build page
tests/{worker,client,admin,e2e}/
```

---

### Task 0: Spec edits and dependencies

**Files:** `SPEC.md` (local), `package.json`.

- [ ] **Step 1:** Update `SPEC.md` before any code: add `ft` (per-field edit times) to synced tables; define the sync request and response (Task 2 types); replace the 5-second poll with pull-to-refresh (section 6.1 item 6); operations per request capped at 25; Phase 2 keeps the shopping screens as a prototype.
- [ ] **Step 2:** `npx npm@11 i dexie dexie-react-hooks` and `-D fake-indexeddb`. Commit.

### Task 1: Synced tables migration

**Files:** Create `migrations/0002_synced_tables.sql`; test `tests/worker/migrations.test.ts` (extend).

**Produces:** tables `places(id, household_id, name, position, show_at_home, hidden_at)`, `shops(id, household_id, place_id, name, note, position, hidden_at)`, `categories(id, household_id, name)`, `items(id, household_id, name, category_id, note, at_home, at_home_updated_at, hidden_at)`, `sources(id, household_id, item_id, place_id, shop_id, position)`; each also has `rev INTEGER NOT NULL, updated_at INTEGER NOT NULL, updated_by TEXT NOT NULL, deleted_at INTEGER, ft TEXT NOT NULL DEFAULT '{}'`. Index `(household_id, rev)` on each; `sources` also unique on `(household_id, item_id, place_id, shop_id)` with `shop_id` stored as `''` for none. Entries, ticks and category positions arrive with Phase 3.

- [ ] **Step 1:** Failing test: every table exists with the common columns and a `(household_id, rev)` index (check via `PRAGMA index_list`).
- [ ] **Step 2:** Write the migration. Commit.

### Task 2: Operation types and table specs

**Files:** `src/shared/sync/types.ts`, `schema.ts`, `protocol.ts`; test `tests/client/sync-schema.test.ts`.

**Produces:**
- `type Op = { id: string; v: 1; table: SyncedTable; rowId: string; kind: 'upsert' | 'delete'; fields: Record<string, string | number | boolean | null>; ts: number }`.
- `type SyncedTable = 'places' | 'shops' | 'categories' | 'items' | 'sources'`.
- `TABLE_SPECS: Record<SyncedTable, { fields: Record<string, 'string' | 'number' | 'boolean'; refs: Record<string, SyncedTable>; required: string[] }>` (for example `shops.fields.place_id` refs `places`).
- `sourceId(itemId, placeId, shopId: string | null): string` (`${itemId}|${placeId}|${shopId ?? 'none'}`).
- `validateOp(op: unknown): { ok: true; op: Op } | { ok: false; reason: 'unsupported_version' | 'unknown_table' | 'unknown_field' | 'bad_type' | 'missing_field' | 'bad_id' }`.
- `type SyncRequest = { householdId: string; since: number; syncVersion: string; ops: Op[]; build: number }`, `type SyncResponse = { rev: number; syncVersion: string; full: boolean; rows: Partial<Record<SyncedTable, Row[]>>; applied: string[]; rejected: Array<{ id: string; reason: RejectReason; message: string }>; minimumBuild: number; blocked: boolean; serverTime: number }`.
- `MAX_OPS_PER_SYNC = 25`.

- [ ] **Step 1:** Failing tests: valid op passes; `v: 2` gives `unsupported_version`; unknown table/field, wrong type, a `sources` op whose `rowId` is not `sourceId(...)` of its own fields gives `bad_id`; empty `name` for a place is accepted by the schema (names are validated in the UI).
- [ ] **Step 2:** Implement. Commit.

### Task 3: Field-level merge (shared)

**Files:** `src/shared/sync/merge.ts`; test `tests/client/merge.test.ts`.

**Produces:** `type Row = { id: string; household_id: string; rev: number; updated_at: number; updated_by: string; deleted_at: number | null; ft: Record<string, number>; [field: string]: unknown }` and `applyOp(row: Row | undefined, op: Op, ctx: { now: number; userId: string; householdId: string }): Row`. Each field takes the op's value only if `min(op.ts, ctx.now)` is greater than or equal to that field's time in `ft`; ties go to the later-applied op. `delete` sets `deleted_at` with the same rule. Different fields never affect each other. `applyOp` is pure and never mutates its input.

- [ ] **Step 1:** Failing tests: same field, later time wins in both arrival orders; different fields both kept; a timestamp one hour in the future is clamped to `ctx.now`, so a real edit made after `ctx.now` still wins; applying the same op twice gives an identical row; input row is not mutated.
- [ ] **Step 2:** Implement. Commit.

### Task 4: Server: apply operations

**Files:** `src/server/sync/apply.ts`, `config.ts`; test `tests/worker/sync-apply.test.ts`.

**Consumes:** Tasks 2 and 3. **Produces:** `applyOps(db, args: { householdId: string; userId: string; ops: unknown[]; now: number }): Promise<{ applied: string[]; rejected: Rejection[]; changed: boolean }>`.

Behaviour: skip operations already in `applied_operations` (report them as applied, change nothing); validate each (Task 2); check that every ref (`place_id`, `item_id`, `shop_id`, `category_id`) names a live row in the same household, counting rows created earlier in the same batch; merge with `applyOp`; write all changed rows and the applied IDs in one D1 batch whose first statement raises `households.rev` by 1 only if it still equals the value read (`UPDATE households SET rev = rev + 1 WHERE id = ? AND rev = ?`) and whose later statements are conditional on that bump having happened. If the guard fails, re-read and retry up to 3 times, then throw `SyncBusy`. Rows use the new `rev`. If nothing changed (all duplicates or rejected) `rev` does not move. Rejections log nothing about field values.

- [ ] **Step 1:** Failing tests (Review Focus 1 to 3): duplicate op leaves the row and `rev` unchanged the second time; an old edit arriving after a newer one does not overwrite it; a `shops` op with a `place_id` from another household is rejected with `bad_reference` and a later valid op in the same batch still applies; two concurrent `applyOps` calls on one household both succeed and produce distinct, increasing `rev`s; an op from `v: 1` with unknown field is rejected `unknown_field`.
- [ ] **Step 2:** Implement. Commit.

### Task 5: Server: pull, full resync and the sync route

**Files:** `src/server/sync/pull.ts`, `src/worker/routes/sync.ts`; test `tests/worker/sync-route.test.ts`.

**Produces:** `changesSince(db, householdId, since: number): Promise<Partial<Record<SyncedTable, Row[]>>>` (every table, `rev > since`, ordered by `rev`, includes soft-deleted rows so clients learn of deletions); `POST /api/sync` (auth, membership, Origin) that: records the session's build number if it changed; applies operations; returns rows changed since `since`; returns everything (`full: true`) when the client's `syncVersion` differs or its `since` is ahead of the server's `rev`; returns `minimumBuild` from `app_config`. If the client's `build` is below `minimumBuild`, operations are still applied but `rows` is empty and `blocked: true`. A request with no operations and `since == rev` costs one household read.

- [ ] **Step 1:** Failing tests: two people (A, B) in one household: A's op appears in B's next pull and not before; B in another household gets 403; unknown `syncVersion` returns `full: true` with every row; `since` ahead of `rev` returns `full: true`; a build below the minimum still applies operations but returns no rows and `blocked: true`; more than `MAX_OPS_PER_SYNC` operations returns 413 with nothing applied; a quiet sync returns `rows: {}`.
- [ ] **Step 2:** Implement. Commit.

### Task 6: Logs on the server

**Files:** `src/server/logs.ts`, `src/worker/routes/logs.ts`; test `tests/worker/logs.test.ts`.

**Produces:** `recordLogs(db, args: { userId: string; sessionId: string; build: number; events: ClientEvent[]; now: number }): Promise<{ stored: number }>` where `ClientEvent = { level: 'info' | 'warn' | 'error'; event: string; details?: Record<string, string | number | boolean>; at: number }`. Limits: at most 200 events per session per day (extra are dropped); `event` and detail keys must match `^[a-z0-9_.:-]{1,60}$`; string detail values are cut to 200 characters; each insert also deletes up to 20 rows older than 30 days. `POST /api/logs`. `app.onError` in the Worker records an `error` row (route and error name only) and still returns 500 JSON; failures inside logging are swallowed.

- [ ] **Step 1:** Failing tests: events stored with user, session, build; the 201st event of a day is dropped; rows older than 30 days are removed gradually; a detail key like `item name` is dropped; a throwing route produces a log row and a 500; a failing logger does not change the response of `POST /api/sync`.
- [ ] **Step 2:** Implement. Commit.

### Task 7: Client database and outbox

**Files:** `src/client/db/db.ts`, `outbox.ts`, `mutate.ts`; test `tests/client/db.test.ts` (fake-indexeddb).

**Produces:** Dexie database `grocery` with `version(1)` stores: `meta` (key), `outbox` (`++seq, householdId`), one table per synced table keyed by `id` and indexed by `householdId`, `events` (`++id`). Declaring `version(2)` later must keep `outbox`. `enqueue/peekBatch(householdId, n)/removeOps(seqs)/countPending(householdId)`. `mutate(householdId, userId, ops: Op[]): Promise<void>` runs **one** Dexie transaction that applies each op to local rows with `applyOp` (optimistic, `rev` kept as is) and appends the ops to the outbox. `wipeHousehold(householdId)` and `wipeAll()`.

- [ ] **Step 1:** Failing tests: `mutate` writes row and outbox entry together, and neither when the transaction throws; ops come back in insertion order; a simulated schema upgrade (open v1 with data, reopen with a v2 that adds a table) keeps the outbox and rows; `wipeHousehold` deletes that household's rows and ops only.
- [ ] **Step 2:** Implement. Commit.

### Task 8: Sync engine

**Files:** `src/client/sync/engine.ts`, `status.ts`, `triggers.ts`; test `tests/client/engine.test.ts` (fake-indexeddb, stubbed `fetch`).

**Consumes:** Tasks 2, 3, 7. **Produces:** `createSyncEngine(deps: { fetch: typeof fetch; db: GroceryDb; now: () => number; build: number; onEvent: (e: ClientEvent) => void }): SyncEngine` with `syncNow(householdId): Promise<SyncResult>`, `status$` (`{ state: 'synced' | 'syncing' | 'offline' | 'error' | 'update_required' | 'signed_out'; waiting: number; lastSync: number | null; lastError: string | null }`), and `start(getActiveHousehold)/stop()`.

Behaviour:
- Sends up to 25 oldest outbox ops; on success removes `applied` and `rejected` ops from the outbox, stores rejections as notices (plain words), applies returned rows to Dexie (higher `rev` wins), then **rebases**: re-applies still-waiting ops on top so the screen never flickers back; repeats while ops remain; saves `rev` and `syncVersion` per household in `meta`.
- `full: true` replaces that household's local rows, keeps the outbox.
- Network error: state `offline`, ops stay; auto retries back off 2s, 4s, … up to 60s; manual "Sync now" ignores backoff.
- 401 on `/api/sync`: `wipeAll()`, state `signed_out`. 403 for a household: `wipeHousehold`, state stays usable for other households.
- `blocked: true`: state `update_required` (see Task 10).
- Triggers: on start, `visibilitychange` to visible, `online`, after `mutate` (300 ms debounce), and an explicit `syncNow` from pull-to-refresh or the Sync now button. No timers.
- Only one sync in flight per household.

- [ ] **Step 1:** Failing tests: queued ops sent in order and cleared when applied; a rejected op is removed and surfaced, later ops still sent; offline error keeps ops and reports `waiting`; two `syncNow` calls at once make one request; waiting ops are re-applied over pulled rows (rebase); `full` replaces rows but keeps the outbox; 401 wipes all local data; 403 wipes only that household; no timers are ever scheduled (fake timers advance a minute with no request); 30 queued ops go out as 25 then 5.
- [ ] **Step 2:** Implement. Commit.

### Task 9: Offline-capable login gate and status bar

**Files:** modify `src/client/auth/Gate.tsx`, `session.tsx`, `App.tsx`; create `src/client/SyncStatus.tsx`; test `tests/client/gate-offline.test.tsx`.

**Produces:** a `PullToRefresh` wrapper around the main screen: dragging down from the top past 70 px (touch) calls `syncNow` for the active household and shows "Refreshing…", then "Updated just now"; desktop gets a visible Refresh button in the status bar. (An installed iPhone app has no browser pull-to-refresh, so this is our own.) After a successful `/api/me` the person and household list are cached in `meta`. When the server cannot be reached and a cached login exists, the app opens normally ("Everything works offline except entering an invite code"). `SyncStatus` shows "Synced", "Syncing…", "Offline, 3 changes waiting" or "Problem: tap for details" (links to Diagnostics). Sign out calls the server, then `wipeAll()`.

- [ ] **Step 1:** Failing tests: pulling down past the threshold from the top calls `syncNow` once, a short pull or a pull when not at the top does not; unreachable server with cached login opens the app; unreachable with no cache shows the retry screen; status text for each state including singular and plural "change"/"changes"; sign out wipes local data.
- [ ] **Step 2:** Implement. Commit.

### Task 10: App updates

**Files:** `src/client/update/updater.ts`, `UpdateScreens.tsx`; `src/server/sync/config.ts` (extend); `admin/app.ts` (minimum build page); tests `tests/client/updater.test.tsx`, `tests/worker/min-build.test.ts`, `tests/worker/admin.test.ts` (extend).

**Produces:**
- Client: `checkForUpdate()` runs on open, return to foreground and reconnect (`registration.update()`). `registerSW({ onNeedRefresh })` sets `updateAvailable`; a banner "Update available" with an **Update** button calls `updateSW(true)`. A waiting worker otherwise installs the next time the app opens.
- Required update: when status is `update_required`, a full-screen "Update now" is shown **after** waiting changes were sent (the sync that discovered the minimum already pushed them). Pressing it checks for an update and reloads once. After reload, if still below the minimum, show "Close and reopen the app" with a Retry button; a `sessionStorage` counter guarantees no reload loop. An offline phone is never forced; the check happens on reconnect.
- Server: `getMinimumBuild(db)`, `setMinimumBuild(db, n, currentBuild)` throws if `n > currentBuild`; admin page "Minimum version" shows current build (from `app_config.current_build`, written by the admin tool at start from the working tree's build number) and sets the minimum.

- [ ] **Step 1:** Failing tests: `setMinimumBuild` above current throws; admin page refuses it with a readable message; client shows Update available when a waiting worker is reported; required screen shows only after the push finished; a second visit below the minimum shows "Close and reopen" and does not reload again; offline state never shows the required screen.
- [ ] **Step 2:** Implement. Commit.

### Task 11: Diagnostics, event log and reports

**Files:** `src/client/diagnostics/events.ts`, `capture.ts`, `report.ts`; replace `src/client/screens/Diagnostics.tsx`; `admin/app.ts` (Logs page); tests `tests/client/diagnostics.test.tsx`, `tests/worker/admin.test.ts` (extend).

**Produces:** `logEvent(level, event, details?)` keeps the newest 200 in `events` and queues errors for the server. `installErrorCapture()` hooks `window.onerror` and `unhandledrejection`. Details are sanitised with the same key and value rules as Task 6 and never include operation fields. Events and reports are sent with `POST /api/logs` after a sync, or later if offline. The Diagnostics screen shows build number, online status, last successful sync, waiting changes, last error and household name, with **Sync now**, **Check for update**, **Copy details** (plain text, no names or codes) and **Send report**. The admin Logs page lists rows by person, device, build and time with filters.

- [ ] **Step 1:** Failing tests: 250 events keep the newest 200; sanitiser drops item names, notes and anything shaped like an invite code or token; an uncaught error becomes a queued `error` event; a report made offline is sent after reconnect; Copy details contains the build and last error but no household or item text; admin Logs page filters by person and build.
- [ ] **Step 2:** Implement. Commit.

### Task 12: Data layer, places, shops and categories

**Files:** `src/client/data/places.ts`, `categories.ts`; `src/client/screens/Settings.tsx` (replace the prototype's places section); tests `tests/client/places.test.tsx`.

**Produces:** `addPlace(name)`, `renamePlace`, `setShowAtHome(placeId, on)`, `hidePlace/unhidePlace`, `addShop(placeId, name, note)`, `editShop`, `hideShop`, `addCategory(name)`, `renameCategory`; each builds `Op`s and calls `mutate`. Hooks `usePlaces()`, `useShops(placeId)`, `useCategories()` (`useLiveQuery`, hidden rows excluded unless asked). New rows go at the bottom (`position` as a fractional index string; helper `positionAfter(last?: string)`). A place is editable data, never hardcoded.

- [ ] **Step 1:** Failing tests: adding a place from the Settings screen makes it appear immediately and queues exactly one operation; hiding hides it from choices but keeps the row; empty names are refused with a message; `positionAfter` always sorts after its input.
- [ ] **Step 2:** Implement. Commit.

### Task 13: Inventory, sources and the real Lists home

**Files:** `src/client/data/items.ts`; `src/client/screens/Inventory.tsx` (real), `Lists.tsx` (real places), move the Phase 0 shopping screens and `store.tsx`/`data.ts` to `src/client/screens/prototype/` behind `#/proto/...`; update the router and `App.tsx`; tests `tests/client/inventory.test.tsx`.

**Produces:** `addItem({ name, categoryId, note, sources: Array<{ placeId; shopId | null }> })`, `editItem`, `hideItem`, `linkSource(itemId, placeId, shopId)` / `unlinkSource` (deterministic `sourceId`; unlink is a `delete` op), `useItems()`, `useSources(itemId)`. The inventory screen supports search (existing fuzzy matcher moved to `src/shared`), browse by category or place, add and edit. The Lists tab shows the real places with "N items can be bought here" and a note that shopping lists arrive in Phase 3, plus a clearly labelled link to the Phase 0 prototype.

- [ ] **Step 1:** Failing tests: adding an item with two sources queues one item op and two source ops in one transaction; linking the same source twice from two "phones" produces one row (same id); fuzzy search finds "mlik" for "Milk powder"; the Lists tab shows only real, non-hidden places; hiding an item removes it from search results but keeps its sources.
- [ ] **Step 2:** Implement. Commit.

### Task 14: End-to-end checks

**Files:** `tests/e2e/sync.spec.ts`, `tests/e2e/updates-logs.spec.ts`; `scripts/e2e-*.ts` (reuse).

- [ ] **Step 1:** Two persistent browser profiles, both logged in: profile A goes offline (`context.setOffline(true)`), adds an item and a place, closes and reopens the browser, goes online; profile B sees both within 15 seconds, with no duplicate rows.
- [ ] **Step 2:** Through the app, add a place with no code change and see it in the Lists tab and Settings of the other profile.
- [ ] **Step 3:** API check: post the same sync request twice with Playwright's `request`; second response has the same `rev` and no new rows.
- [ ] **Step 4:** Forced update: A creates a change offline; admin sets the minimum build above the app's; A reconnects: the change reaches B, A shows "Update now", then "Close and reopen the app" (no reload loop); lowering the minimum restores A.
- [ ] **Step 5:** Throw an uncaught error in a page; it appears in the admin Logs page with the right person and build. Commit.

### Task 15: Docs and gate

**Files:** `README.md`, `CLAUDE.md`, `scripts/deploy-lib.ts` (no change expected), `docs/`.

- [ ] **Step 1:** README: explain testing sync with two profiles and offline mode in desktop Chrome on `localhost`; document the admin Logs and Minimum version pages.
- [ ] **Step 2:** Run the full gate stages individually: lint, `tsc -b`, `npm test`, `npm run test:e2e`, production build bundle check. Commit.

---

## Open Decisions for the Owner

1. **Lists tab.** The shopping screens stay as the Phase 0 prototype (moved under `#/proto`) until Phase 3. The Lists tab shows real places only. OK?
2. **Per-field edit times (`ft`) now.** Phase 4 needs them for "same field: latest wins, different fields: both kept". Adding the column now avoids a data migration later. OK?
3. **No polling.** Changes from other people arrive on open, on returning to the app, on reconnecting, after your own changes, and when you pull down to refresh. (Resolved: owner chose pull-to-refresh instead of the 5-second poll. Revisit in Phase 3 if two phones in one shop need to see ticks sooner. If polling is added it must be gentle for battery life: a long interval, only while a list is on screen, paused when the app is hidden, backing off when nothing changes.)
4. **Real-iPhone check.** The spec's Phase 2 "done when" includes an installed app on a real iPhone in airplane mode. You have deferred phone checks, so it stays as a pending manual item for Phase 6.
5. **Forced-update test.** With one build, the test simulates an old build by raising the minimum above the app's build number. A true two-build test is manual in Phase 6.
6. **Spec edits** listed in Task 0, made before code.

## Self-Review

- **Coverage:** IndexedDB, outbox and sync (7, 8, 9); app updates (10); diagnostics and logs (6, 11); places, shops, categories, items, sources (12, 13); every Phase 2 "done when" item has an end-to-end or API check (14), except the real-iPhone item (decision 4).
- **Type names:** `Op`, `SyncRequest`, `SyncResponse`, `Row`, `applyOp`, `applyOps`, `changesSince`, `mutate`, `ClientEvent` are used with the same names in later tasks.
- **Proportion:** signatures, behaviour and tests only; no function bodies.
