# Phase 1: Foundation and Login Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A locally running app where the owner invites someone through a local-only admin tool, that person joins from a second browser profile with a code, and stays logged in. No Cloudflare account needed.

**Architecture:** One Cloudflare Worker (Hono) serves `/api/*` and the built React app, backed by a local D1 database. Shared server logic (codes, sessions, invites, accounts) lives in `src/server/` and is imported by both the Worker and a separate Node admin server in `admin/` that binds to `127.0.0.1` and reaches the same local D1 through Wrangler's platform proxy. The Worker never imports from `admin/`.

**Tech Stack:** TypeScript, React, Vite, Hono, Cloudflare D1 + Wrangler (local mode), Vitest (+ `@cloudflare/vitest-pool-workers` for Worker tests), Playwright, `qrcode`.

**Spec:** `SPEC.md` (local only, git-ignored). Sections 3.7, 3.8, 4.1 to 4.4, 5, 7, 10 (Phase 1).

## Global Constraints

- Node 22 (`.nvmrc`). Everything runs with no Cloudflare account or login.
- Same code and migrations locally and in production; only config and secrets differ.
- Public repo: no secrets or personal data anywhere; sample data is invented.
- Codes: at least 50 bits of randomness, easily confused characters excluded. Session tokens: 256 bits. Store only SHA-256 hashes of both.
- Code use is one atomic UPDATE. Failed attempts are rate limited. Invites expire after 7 days.
- Session cookie: `Secure`, `HttpOnly`, `SameSite=Lax`, 1 year, renewed on use. Check `Origin` on every write. Production always `Secure`.
- Every request checks household membership. `noindex` on the app.
- Admin tool listens on `127.0.0.1` only; its code must not be in the deployed Worker (a test checks the bundle).
- All time comes from one replaceable clock that does not exist in production builds (a test checks).
- IDs use `crypto.getRandomValues`, never `crypto.randomUUID` or `crypto.subtle` on the client (plain `http://` phones lack them). Wake lock is optional.
- Ordinary commands never touch production. Only `:live` commands and deploy may.
- Commit each small working change with tests passing; bug fixes start with a failing test.

## Review Focus

1. Code typed with lowercase, spaces or hyphens still works; wrong characters give a clear "check the code" message.
2. Opening `/join#CODE` in a browser must not use up the code (no API call on page load).
3. Two phones submitting the same code at once: exactly one wins.
4. A code that expires exactly at the boundary, and after the test clock is moved forward.
5. A removed person's live session gets 403 on their next request; a revoked session cookie never authenticates.

## File Structure

```
src/client/           existing prototype moved here (App, screens, store, styles)
src/client/auth/      join page, code entry, session gate
src/shared/           clock.ts, ids.ts, types.ts used by client, worker and admin
src/server/           crypto.ts, clock.ts, invites.ts, sessions.ts, accounts.ts, rateLimit.ts, db.ts
src/worker/           index.ts (Hono app), routes/{join,me,households}.ts, middleware.ts
admin/                server.ts, views.ts, db.ts (local-only; never imported by the Worker)
migrations/           0001_accounts.sql
scripts/              seed.ts, reset-db.ts, deploy.ts, check-bundle.ts
tests/                worker/*.test.ts, admin/*.test.ts, e2e/*.spec.ts
wrangler.jsonc  vitest.config.ts  playwright.config.ts
```

---

### Task 0: Toolchain check

**Files:** Create `docs/superpowers/plans/toolchain-notes.md` (short).

- [ ] **Step 1:** In a scratch copy, confirm each works on Node 22 with the installed Vite: `@cloudflare/vite-plugin` (Worker inside `vite dev`), `@cloudflare/vitest-pool-workers`, `vite-plugin-pwa`, `hono`, `wrangler` (local D1 persists under `.wrangler/state`), `getPlatformProxy` from `wrangler`.
- [ ] **Step 2:** For each that fails, record the fallback: plain `wrangler dev` plus a Vite proxy; hand-written service worker; Vitest with `better-sqlite3`-backed D1 shim.
- [ ] **Step 3:** Check current Cloudflare docs for D1 queries per invocation on Free (50 vs 1000) and record the number used to size batches. Commit notes.
- **Gate:** report results to the owner before Task 1 if any fallback is needed.

### Task 1: Restructure and Worker skeleton

**Files:** Move `src/*` to `src/client/`; create `src/worker/index.ts`, `wrangler.jsonc`, `src/shared/types.ts`; modify `vite.config.ts`, `package.json`; test `tests/worker/health.test.ts`.

**Produces:** `export default app` (Hono) from `src/worker/index.ts` with `GET /api/health -> { ok: true }`; `Env = { DB: D1Database; ASSETS: Fetcher; DEV_INSECURE_COOKIES?: string; APP_URL: string }` in `src/shared/types.ts`. `wrangler.jsonc`: `assets` with SPA fallback and `run_worker_first: ["/api/*"]`, D1 binding `DB`, `d1_databases[].database_id` as a placeholder that local mode ignores.

- [ ] **Step 1:** Failing test: `GET /api/health` returns 200 `{ ok: true }` (Worker pool).
- [ ] **Step 2:** Move files, fix imports, build Worker entry, make test pass; `npm run build` and `npm run lint` clean.
- [ ] **Step 3:** Scripts: `dev` (everything), `test`, `build`. Commit.

### Task 2: One replaceable clock

**Files:** `src/shared/clock.ts`, `src/server/clock.ts`; tests `tests/worker/clock.test.ts`, `scripts/check-bundle.ts`.

**Produces:** `now(): number` (client/shared, ms) and `serverNow(db: D1Database): Promise<number>`. Both return `Date.now()` in production. When the compile-time flag `__DEV_TOOLS__` is true, they add `app_config.clock_offset_ms`. `setClockOffset(db, ms)` exists only under the flag.

- [ ] **Step 1:** Failing tests: with the flag on and offset +8 days, `serverNow` is 8 days ahead; with the flag off the symbol `setClockOffset` and the string `clock_offset_ms` are absent from a production Worker and client bundle (checked by `scripts/check-bundle.ts`, run as a test).
- [ ] **Step 2:** Implement with Vite/Wrangler `define` for `__DEV_TOOLS__` (true only for `dev`/test, false for `build`).
- [ ] **Step 3:** Commit.

### Task 3: Accounts migration, reset and seed

**Files:** `migrations/0001_accounts.sql`, `scripts/reset-db.ts`, `scripts/seed.ts`; test `tests/worker/migrations.test.ts`.

**Produces:** Tables exactly as spec section 5 "Accounts, not synced": `users, households, memberships, invites, sessions, applied_operations, app_config, logs`, plus `rate_limits(key TEXT, window_start INTEGER, count INTEGER, PRIMARY KEY(key, window_start))` and `users.removed_at`. Indexes: `invites(code_hash)` unique, `sessions(token_hash)` unique, `memberships(user_id)`, `memberships(household_id)`. Scripts `db:reset` (wipe local state, apply migrations) and `db:seed` (two households, four invented people, memberships; places arrive with Phase 2 tables).

- [ ] **Step 1:** Failing test: applying migrations to an empty local D1 creates every table and index; `seed` yields 2 households and the expected memberships; seed output contains no real-looking data.
- [ ] **Step 2:** Write migration and scripts (`wrangler d1 migrations apply DB --local`, never `--remote`). Commit.

### Task 4: Crypto helpers

**Files:** `src/server/crypto.ts`, `src/shared/ids.ts`; test `tests/worker/crypto.test.ts`.

**Produces:**
- `generateInviteCode(): string` formatted `XXXX-XXXX-XXX` (11 characters from the 31-symbol alphabet `ABCDEFGHJKMNPQRSTUVWXYZ23456789`, about 54 bits, rejection sampling for uniformity).
- `normalizeCode(input: string): string | null` (uppercase, strip spaces and hyphens, reject characters outside the alphabet).
- `generateSessionToken(): string` (32 random bytes, base64url).
- `sha256Hex(input: string): Promise<string>`.
- `newId(): string` in `src/shared/ids.ts` (UUID v4 via `crypto.getRandomValues`).

- [ ] **Step 1:** Failing tests: code matches the pattern and alphabet over 1,000 samples; `normalizeCode(' abcd-efgh-jkm ')` equals `'ABCDEFGHJKM'`; input containing `O`, `0`, `I`, `L` or `1` returns `null`; token decodes to 32 bytes; `sha256Hex('abc')` equals the known SHA-256 vector; `newId` matches UUID v4 and never calls `randomUUID` (spy).
- [ ] **Step 2:** Implement; add a lint rule or test that greps `src/` for `randomUUID` and `crypto.subtle` in client code. Commit.

### Task 5: Invite logic

**Files:** `src/server/invites.ts`, `src/server/rateLimit.ts`; test `tests/worker/invites.test.ts`.

**Consumes:** Task 2 `serverNow`, Task 4 helpers. **Produces:**
- `createInvite(db, { userId, householdIds }): Promise<{ id: string; code: string; expiresAt: number }>` (7 days; stores only `code_hash`).
- `redeemInvite(db, { code, ipKey, deviceLabel, build }): Promise<RedeemResult>` where `RedeemResult = { ok: true; userId: string; householdIds: string[]; token: string } | { ok: false; reason: 'invalid' | 'used' | 'expired' | 'cancelled' | 'rate_limited' }`.
- `cancelInvite(db, id): Promise<void>`.
- `checkRate(db, key: string, limit: number, windowMs: number): Promise<boolean>`.

Redeem uses one `UPDATE invites SET used_at=? WHERE code_hash=? AND used_at IS NULL AND cancelled_at IS NULL AND expires_at>? RETURNING user_id, household_ids`; on zero rows a follow-up SELECT chooses the reason. Memberships are created at redemption, in the same D1 batch as the session.

- [ ] **Step 1:** Failing tests: valid code redeems once and creates memberships for every listed household; second use returns `used`; after `+7 days` returns `expired`; at `expires_at - 1ms` still works and at `expires_at` fails; cancelled returns `cancelled`; unknown returns `invalid`; 10 `Promise.all` redemptions of one code yield exactly one success; 6 wrong codes from one `ipKey` in a window returns `rate_limited` on the next try; the DB never contains the plain code.
- [ ] **Step 2:** Implement. Commit.

### Task 6: Sessions, auth middleware, API routes

**Files:** `src/server/sessions.ts`, `src/worker/middleware.ts`, `src/worker/routes/join.ts`, `src/worker/routes/me.ts`; tests `tests/worker/auth.test.ts`.

**Produces:**
- `createSession(db, { userId, deviceLabel, build }): Promise<string>` (returns the token).
- `authenticate(db, token): Promise<{ userId: string; sessionId: string } | null>` (rejects revoked, expired, removed users; extends `expires_at` to now + 1 year and updates `last_seen_at`).
- `revokeSessions(db, userId): Promise<void>`.
- Hono middleware `requireAuth` (sets `c.var.user`) and `checkOrigin` (rejects POST/PUT/PATCH/DELETE when `Origin` is missing or differs from `APP_URL`).
- Routes: `POST /api/join {code, deviceLabel}` sets the cookie `session=<token>` and returns `{ user, households }`; `GET /api/me`; `POST /api/logout`.
- Cookie flags: always `Secure; HttpOnly; SameSite=Lax; Max-Age=31536000`, except `Secure` is dropped only when `__DEV_TOOLS__` and `DEV_INSECURE_COOKIES==='1'`.

- [ ] **Step 1:** Failing tests: join sets the cookie with all production flags (with the dev flag off); `GET /api/me` without cookie is 401; with a revoked, expired or tampered token is 401; a cross-origin POST is 403; use extends the session; a build with the dev flag off ignores `DEV_INSECURE_COOKIES`.
- [ ] **Step 2:** Implement. Commit.

### Task 7: Household isolation

**Files:** `src/worker/routes/households.ts`; test `tests/worker/isolation.test.ts`.

**Produces:** middleware `requireMember` (loads `:hid`, checks membership, else 403) reused by every household route in later phases; routes `GET /api/households/:hid` (`{ id, name }`) and `GET /api/households/:hid/members` (`[{ id, name }]`).

- [ ] **Step 1:** Failing tests with two households and three people: a member reads their own household; a member of A gets 403 for B; unknown household id gets 403 (not 404); a person removed from A gets 403 on their next request; a person with no memberships left is signed out (sessions revoked) so `/api/me` is 401.
- [ ] **Step 2:** Implement. Commit.

### Task 8: Account operations (shared by admin)

**Files:** `src/server/accounts.ts`; test `tests/worker/accounts.test.ts`.

**Produces:** `createHousehold(db, name)`, `renameHousehold(db, id, name)`, `createPerson(db, { name, householdIds }): Promise<{ userId; invite }>` (creates the user and an invite; memberships only on redemption), `addToHousehold(db, userId, householdId)` (existing people join directly), `removeFromHousehold`, `removePerson` (sets `removed_at`, revokes sessions, clears memberships), `issueNewPhoneCode(db, userId)`, `signOutEverywhere(db, userId)`, `listDevices(db): Device[]` (person, label, build, last seen).

- [ ] **Step 1:** Failing tests per operation, including: a new-phone code ties to the existing person and keeps their memberships; sign out everywhere revokes all sessions; removing a person invalidates unused codes.
- [ ] **Step 2:** Implement. Commit.

### Task 9: Admin server (households, people, invites, devices)

**Files:** `admin/server.ts`, `admin/views.ts`, `admin/db.ts`; tests `tests/admin/admin.test.ts`; npm scripts `admin`.

**Consumes:** Task 8. **Produces:** a Node server using `@hono/node-server`, bound to `127.0.0.1:8788` (refuses other hosts). `admin/db.ts` exports `openLocalDb(): Promise<D1Database>` via Wrangler `getPlatformProxy` pointing at the same persisted state as `dev`. Pages: Households (create, rename), People (add, remove, add to household), Invites (create with name and households, shows code and a QR from `qrcode` pointing at `${APP_URL}/join#CODE`, cancel, status), Devices (list, sign out everywhere), and a "Test clock" control (set offset) shown only when `__DEV_TOOLS__`. A banner shows "LOCAL DATA". `admin:live` is not built in this phase (see Open Decisions).

- [ ] **Step 1:** Failing tests: server listens only on `127.0.0.1` (a request to the machine's LAN address is refused); QR payload decodes to `APP_URL + '/join#' + code`, never the admin address; creating a person through the admin routes yields a redeemable code.
- [ ] **Step 2:** Implement with server-rendered HTML and no client framework. Commit.

### Task 10: Admin code stays out of the Worker

**Files:** `admin/marker.ts` exports `ADMIN_TOOL_MARKER = 'ADMIN_TOOL_MARKER_7f3a'`; extend `scripts/check-bundle.ts`; test `tests/admin/bundle.test.ts`.

- [ ] **Step 1:** Failing test: run `wrangler deploy --dry-run --outdir <tmp>` and assert the output contains neither the marker, `127.0.0.1`, `getPlatformProxy`, nor `clock_offset_ms`; also assert no file under `src/worker/` or `src/server/` imports from `admin/`.
- [ ] **Step 2:** Make it pass. Commit.

### Task 11: Client: join page, code entry, session gate

**Files:** `src/client/auth/Join.tsx`, `CodeEntry.tsx`, `Gate.tsx`, `src/client/api.ts`; modify `App.tsx` (prototype screens render only when authenticated); tests `tests/client/auth.test.tsx` (Vitest + Testing Library).

**Produces:** route `#/join` is not used; the path is `/join` with the code in the hash. `Join` shows "Add to Home Screen" steps (iPhone and Android), the code in large type, and "Continue in the browser"; it makes no network call on load. `CodeEntry` posts `/api/join`, maps each failure reason to plain words ("This code was already used", "This code has expired, ask for a new one", "Check the code and try again", "Too many tries, wait a few minutes"). `Gate` calls `/api/me`; on 401 shows `CodeEntry`; the household switcher lists real households. `api.ts` sends the build number header `X-Build`.

- [ ] **Step 1:** Failing tests: loading `/join#CODE` makes zero fetch calls; entering a lowercase code with spaces submits the normalized value; each failure reason shows its message; a 401 from `/api/me` shows code entry; success shows the household list.
- [ ] **Step 2:** Implement. Commit.

### Task 12: Installable PWA

**Files:** `public/manifest.webmanifest`, `public/icons/*.png` (generated from `public/favicon.svg` by `scripts/make-icons.ts`), service worker via `vite-plugin-pwa` (or hand-written per Task 0), `public/_headers`; modify `index.html`.

**Produces:** manifest (name, `display: standalone`, `start_url: /`, 192 and 512 icons, maskable), `apple-touch-icon`, `noindex` meta, service worker that precaches the build. `_headers` sets `Cache-Control: no-cache` for `/`, `/index.html`, `/sw.js`.

- [ ] **Step 1:** Failing check (`tests/e2e/pwa.spec.ts`): the production build served on `localhost` registers a service worker, serves a valid manifest, and returns `no-cache` on `/` and `/sw.js`.
- [ ] **Step 2:** Implement. Manual note for the owner: installing on an iPhone happens in Phase 6; here, check "Install" appears in desktop Chrome. Commit.

### Task 13: Local commands and the plain-http phone command

**Files:** `package.json` scripts, `README.md`, `.dev.vars.example`.

**Produces:** `dev` (Worker + client with hot reload, local D1), `db:reset`, `db:seed`, `admin`, `phone` (production build over plain `http://` on the LAN, sets `DEV_INSECURE_COOKIES=1` for that run only), `test`, `test:e2e`. README lists each command and the "paste the invite code" flow.

- [ ] **Step 1:** Failing test: with `phone` settings a join over `http://` succeeds and the cookie lacks `Secure`; the same request with the production build flags keeps `Secure`.
- [ ] **Step 2:** Implement and document. Commit.

### Task 14: End-to-end join test (two profiles)

**Files:** `tests/e2e/join.spec.ts`, `playwright.config.ts`.

- [ ] **Step 1:** Playwright test using a persistent browser context (a real profile directory): create a person and invite via the admin API, open `/join#CODE` in profile B and verify the code is still unused, enter it in the app, see the household; close and reopen profile B and verify still logged in; reuse the same code in profile C and see "already used"; with the test clock +8 days a fresh invite shows "expired"; cancel an invite and verify "cancelled".
- [ ] **Step 2:** Run it; fix until green. Commit.

### Task 15: Deploy gate (checks only)

**Files:** `scripts/deploy.ts`, npm script `deploy`.

**Produces:** a command that runs lint, unit tests, e2e, production build, bundle check (Task 10), and applies all migrations to a fresh local database. It stops on any failure. It then refuses to continue unless an ignored `production.config.json` exists, and asks the owner to type `deploy` before calling `wrangler deploy`. No deploy happens in this phase.

- [ ] **Step 1:** Failing test: the script exits non-zero when any stage fails and never reaches `wrangler deploy` without confirmation.
- [ ] **Step 2:** Implement. Final full run of every command; update `CLAUDE.md` with the commands. Commit.

---

## Open Decisions for the Owner

1. **`admin:live` timing.** It needs a Cloudflare login, so I would build it in Phase 6 and keep this phase local only. (The spec lists it under the admin tool in general.)
2. **Previous-version migration check** in the deploy command needs a database from an earlier release. With one migration there is nothing earlier, so I would add it at the first migration after launch.
3. **Test clock storage.** I would keep the offset in `app_config.clock_offset_ms`, with the code that reads and writes it compiled out of production. The column itself would exist in production but stay unused.
4. **Spec edits I'd make first:** add a `rate_limits` table and `users.removed_at` to section 5; note that sample places arrive with the Phase 2 tables.

## Self-Review

- **Coverage:** local commands and sample data (3, 13), migrations (3), test clock (2), sessions (6), installable PWA (12), admin with households, people, invites and QR (8, 9), the spec's "done when" items (14, 7, 5, 9).
- **Gaps accepted:** `admin:live` and the previous-version migration check, both listed above.
- **Types:** `RedeemResult`, `serverNow`, `requireMember` and `newId` are named identically wherever used.
- **Proportion:** signatures and tests only; no function bodies.
