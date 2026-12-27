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

## Trying sync and offline on your computer (Phase 2)

Use two browser profiles (or one normal and one private window) so they are two "phones".

1. `npm run db:reset && npm run db:seed`, then `npm run dev` and `npm run admin` as above.
2. In the admin tool, create two people in "Our home" and join one in each profile.
3. In the first profile, open Settings, add a place (for example Costco), then open Inventory and add an item that can be bought there. In the second profile, pull down on the page (touch screens) or press **Refresh** in the status bar: the place and item appear.
4. Offline: in Chrome, open DevTools, Network, and tick Offline (or use the Offline option in the throttling menu). Keep changing things: the status line reads "Offline, N changes waiting". Close the whole browser and open it again, still offline: the app opens and the changes are still waiting. Untick Offline and everything is sent.
5. Other people's changes arrive when you open the app, come back to it, reconnect, change something yourself, or press Refresh. There is no timer polling (it is left out on purpose to save battery).

Offline testing needs `http://localhost` (the service worker does not exist on plain `http://` over the network, so a real phone only gets the online parts until Phase 6). Run `npm run build && npx vite preview` (or `npm run test:e2e`) to get the service worker; `npm run dev` has none.

### Admin: Logs and Minimum version

- **Logs** (http://127.0.0.1:8788/logs): warnings and errors that phones reported (and server errors), filterable by person and build. 30 days are kept. Phones send only the kind of error and a few plain details, never names, notes or codes.
- **Minimum version** (http://127.0.0.1:8788/version): apps older than the minimum still send their waiting changes, then show "Update now" and receive nothing new. It can never be set above the current version. Locally the current version is the number of commits (or `CURRENT_BUILD`); the deploy command will record it in production in Phase 6.

### The Phase 0 prototype

The shopping screens are still the clickable prototype with sample data, at `#/proto` (a link at the bottom of the Lists tab). Nothing there is saved. Real shopping lists arrive in Phase 3.
