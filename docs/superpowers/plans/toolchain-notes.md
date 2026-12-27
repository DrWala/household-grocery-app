# Phase 1 toolchain notes

Checked on Node 22.22 with Vite 8, Wrangler 4.177.

- **Worker in `vite dev`:** `@cloudflare/vite-plugin` 1.72.4 works (API and SPA both served from one port). Version 2.x no longer reads `wrangler.jsonc` (it wants `cloudflare.config.ts`), so it is pinned to 1.x to keep Wrangler as the single config.
- **Worker tests:** `@cloudflare/vitest-pool-workers` is deprecated; use `@cloudflare/vitest-plugin` (needs Vitest 4).
- **npm:** npm 10's installer crashes on the Vitest install (`edgesOut` error). Run installs with `npx npm@11 i ...`.
- **PWA:** `vite-plugin-pwa` 2.x supports Vite 8.
- **D1 queries per invocation on Free:** the D1 limits page says 50, another Cloudflare page implies 1,000. Sync batches should assume 50.
- **Wrangler** needs Node 22.19 or newer, which `.nvmrc` already guarantees.
