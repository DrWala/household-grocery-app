# Household Grocery App

Family shopping-list PWA. See `CLAUDE.md` for the development rules. Everything runs on your computer; no Cloudflare account is needed until deployment (Phase 6).

Requires Node 22 (`nvm use`).

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Starts the app and API with hot reload at http://localhost:5173 (local database) |
| `npm run db:reset` | Wipes the local database and re-applies all migrations |
| `npm run db:seed` | Loads sample data: two households and four invented people |
| `npm run admin` | Owner admin tool at http://127.0.0.1:8788 (local data only, this computer only) |
| `npm run phone` | Builds and serves over plain `http://` on your Wi-Fi for real phones (no offline or install testing) |
| `npm test` | Unit and API tests |
| `npm run test:e2e` | Browser tests against a production-style build |
| `npm run icons` | Regenerates the app icons |

## Inviting someone locally

1. `npm run db:reset && npm run db:seed`
2. `npm run dev` in one terminal, `npm run admin` in another.
3. In the admin tool, People, enter a name and tick a household, then "Create invite". The code and QR are shown once.
4. In a second browser profile, open the link (`/join#CODE`) or the app, and type the code.

For a real phone, run `npm run phone` and `APP_URL=http://<your computer's address>:4173 npm run admin`, so the QR points at the phone address.

## Test clock

In development builds the admin tool has a "Test clock" page that moves server time forward, to test expired codes and, later, the 7-day auto-clear. It does not exist in production builds (a test checks this).
