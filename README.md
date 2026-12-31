# Household Grocery App

Family shopping-list PWA. See `CLAUDE.md` for the development rules. Everything runs on your computer; no Cloudflare account is needed until deployment (Phase 6).

Requires Node 22 (`nvm use`).

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Starts the app and API with hot reload (local database). Open http://localhost:5173 on this computer, or `http://<your computer's address>:5173` on a phone on the same Wi-Fi |
| `npm run db:reset` | Wipes the local database and re-applies all migrations |
| `npm run db:seed` | Loads sample data: two households and four invented people |
| `npm run admin` | Owner admin tool at http://127.0.0.1:8788 (local data only, this computer only). Restarts itself when you edit `admin/`; refresh the browser tab to see it |
| `npm run phone` | Same idea as `dev` for phones, but serves a finished build (no hot reload) on port 4173. Use it to check the built app. No offline or install testing |
| `npm test` | Unit and API tests |
| `npm run test:e2e` | Browser tests against a production-style build |
| `npm run icons` | Regenerates the app icons |

## Inviting someone locally

1. `npm run db:reset && npm run db:seed`
2. `npm run dev` in one terminal, `npm run admin` in another.
3. In the admin tool, People, enter a name and tick a household, then "Create invite". The code and QR are shown once.
4. In a second browser profile, open the link (`/join#CODE`) or the app, and type the code.

Invite links and QR codes use this computer's home-network address (port 5173) by default, so a pasted link works on other devices. For a real phone, run `npm run dev` and `npm run admin` (or set `APP_URL=...` to override), so the QR points at the phone address (use port 4173 if you run `npm run phone` instead). The phone must be on the same Wi-Fi, and your computer's firewall must allow incoming connections for `node`.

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

## Trying the shopping lists on your computer (Phase 3)

You need two people to see sync properly. Use two browser profiles (or one normal and one private window) on `http://localhost:5173`, each joined with its own invite code (see "Inviting someone locally").

A practice shop, start to finish:

1. Profile A: Settings → add places (for example NTUC and Malaysia) and a few shops; Inventory → add items and tick where each can be bought. An item tagged for two places appears only on the list you choose.
2. Lists → open a place → **Add to list**. It shows everything bought there, grouped by shop; tap items to add them, type a quantity if you like, and tap **Done**. Type in the search box (try a typo like "mlik") to search all items or create a new one. Opening it adds nothing by itself.
3. Profile B: pull down or tap Refresh. B sees A's list. Tick things on both; ticks show who and when. Without refreshing, the list screens also check gently on their own (after 30 seconds, then less often when nothing changes).
4. Tap **Edit** on an item for quantity, notes, moving it to another shop or list, and Move up / Move down. Drag the handle on the left of an item, a category heading or a shop heading to reorder. A handle only appears when there is something to swap with; a removed item comes back in its old position when added again.
5. **Finish shopping** clears what you chose (your own ticks are chosen for you; other people's are listed apart). **Recently bought** (on the Lists tab) lets you put things back.
6. In DevTools → Network, set **Offline** and repeat any of the above; it all works and sends when you go back online.
7. The 7-day clear: with the test clock (see "Test clock"), move the server eight days ahead and pull to refresh; things ticked and never finished clear by themselves and appear under Recently bought as "cleared automatically".

**Still to do by hand (not covered by the automatic tests):** a practice shop with about 20 items and two real phones, one-handed ticking and dragging with a thumb, in a shop with poor signal. That is part of the Phase 5 home trial.

### Admin: Logs and Minimum version

- **Logs** (http://127.0.0.1:8788/logs): warnings and errors that phones reported (and server errors), filterable by person and build. 30 days are kept. Phones send only the kind of error and a few plain details, never names, notes or codes.
- **Minimum version** (http://127.0.0.1:8788/version): apps older than the minimum still send their waiting changes, then show "Update now" and receive nothing new. It can never be set above the current version. Locally the current version is the number of commits (or `CURRENT_BUILD`); the deploy command will record it in production in Phase 6.

### The Phase 0 prototype

The shopping screens are still the clickable prototype with sample data, at `#/proto` (a link at the bottom of the Lists tab). Nothing there is saved. Real shopping lists arrive in Phase 3.
