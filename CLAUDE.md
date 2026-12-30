# Household Grocery App

**At the start of every session, read `SPEC.md` in full.** It is the source of truth and is git-ignored (kept locally only). When a product rule changes, update `SPEC.md` before the code. Build one phase at a time and stop at the end of each phase so the owner can try it locally.

## Local first, always (spec 4.3)
- Every feature, fix and migration must run and be tested locally before deployment. Running locally never needs a Cloudflare account or login; use Wrangler local mode (Worker + local D1).
- Do not use a Cloudflare feature or outside service that cannot run locally. If one seems necessary, ask the owner first.
- Same code and migrations locally and in production; only configuration and secrets differ.
- One deploy command: runs the full test suite and production build, applies all migrations to a fresh local DB and to one holding sample data from the previous version, and stops on any failure.
- Never deploy automatically. Deploy only after the owner has tried the change locally and approved it. No Cloudflare sign-in or deploy before Phase 6.
- Ordinary local commands never read or change production. Only commands ending in `:live`, plus the deploy command, may touch it.
- Provide commands to: start everything, reset the local DB, load sample data (two households, several people, four places; all invented), and `phone` (serves the app over plain `http://` on the home network; no local HTTPS or `mkcert`). Plain http has no service worker, `crypto.randomUUID`, `crypto.subtle` or wake lock, so the app must work without them (IDs via `crypto.getRandomValues`, wake lock optional) and the dev cookie setting must cover this command. Offline and install on a real phone are tested in Phase 6; until then test offline in a desktop browser on `localhost`.
- Local secrets go in an uncommitted `.dev.vars`. A dev-only cookie setting may be needed on `localhost`; production always uses `Secure`.
- Server and client take time from one replaceable clock. It must not exist in production builds, and a test checks this.

## Tooling
- Node 22 (see `.nvmrc`); the system default Node is too old for current Vite.
- Installing packages: npm 10 crashes on some Vitest installs. Use `npx npm@11 i ...` if `npm i` fails with an `edgesOut` error.
- `@cloudflare/vite-plugin` is pinned to 1.x (2.x dropped `wrangler.jsonc`); Worker tests use `@cloudflare/vitest-plugin`.
- Commands are listed in `README.md`: `dev`, `db:reset`, `db:seed`, `admin`, `phone`, `test`, `test:e2e`, `deploy`. `deploy` runs every check and then asks for confirmation; never run it or any `:live` command without the owner's approval.
- Browser tests use their own database in `.wrangler/e2e` (`LOCAL_STATE_DIR`), never your development data.
- Code layout: `src/client` (app: `db` Dexie + outbox, `sync` engine, `data` typed changes and live-query hooks (`entries` ticking/finishing, `order` reordering, `placeList` the shop → category → entry read model, `guards` hiding rules, `members` cached names), `components` shared UI pieces (drag list, wake lock, commit-on-leave input), `update`, `diagnostics`, `screens`; `screens/prototype` is the Phase 0 sample-data prototype under `#/proto`), `src/worker` (API), `src/server` (logic shared by the Worker and the admin tool; `sync/` applies and pulls operations), `src/shared` (client and server; `sync/` holds operation types, validation and the one merge function both sides use), `admin/` (local-only tool; the Worker must never import it, and a test checks the built bundle).
- Sync rules: every change goes through `mutate()` (one IndexedDB transaction: rows plus outbox). The screens read only from IndexedDB. The only timer that syncs is the gentle poller in `sync/polling.ts` (list screens only, visible and online only, 30 s backing off to 5 min); log nothing that could hold a name, note, code or token (`src/shared/logs.ts`).

## Git and public repository rules (spec 4.4)
- The GitHub repository is **public**. Never commit secrets or personal data: not in code, tests, sample data, screenshots, commit messages or this file. Use invented people, shops and items.
- Ignored: `SPEC.md`, `private/`, `.dev.vars`, `.env*`, certificates and keys, local databases, backups, CSV imports, test screenshots and reports, personal Claude Code settings. Real inventory files and backups go in `private/`.
- The live app address, Cloudflare account ID and database ID live in an ignored production config file; commit only the example with placeholders.
- A pre-commit hook (`.githooks/pre-commit`, enabled with `git config core.hooksPath .githooks`) blocks the ignored file types and scans for secrets.
- Before the first push, show the owner the full committed file list and scan the whole history. If a secret is ever pushed, replace it immediately; deleting it from the repo is not enough.
- Commit each small working change with tests passing. One branch per phase, merged when the owner accepts the phase. Fix bugs by writing a failing test first.
- Deploy commands, every `:live` command and any Wrangler command using `--remote` need the owner's approval (enforced in `.claude/settings.json`).
- Tell the owner when they need to do something themselves.
