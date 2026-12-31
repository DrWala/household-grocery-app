import './devtools.ts'
import { openLocalDb } from '../scripts/local-db.ts'
import { createAdminApp } from './app.ts'
import { listenLocal } from './listen.ts'
import { defaultAppUrl, lanAddress } from '../scripts/lan.ts'
import { execSync } from 'node:child_process'
import { setCurrentBuild } from '../src/server/sync/config.ts'

// Invite links and QR codes always use the app's address, never this tool's. By default that is this computer's
// address on the home network (so a pasted link works on other devices too). For `npm run phone`, run:
//   APP_URL=http://<this computer's address>:4173 npm run admin
const appUrl = process.env.APP_URL ?? defaultAppUrl(lanAddress())
const { db } = await openLocalDb()
// The version being worked on is the newest this local app can be; the minimum may never go above it.
const build = (() => { try { return Number(execSync('git rev-list --count HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim()) || 0 } catch { return 0 } })()
// Browser tests pretend a newer version was published (CURRENT_BUILD), so they can raise the minimum above the app's own build.
await setCurrentBuild(db, Number(process.env.CURRENT_BUILD) || build)
const { port } = await listenLocal(createAdminApp(db, { appUrl }).fetch, Number(process.env.ADMIN_PORT ?? 8788))
console.log(`Admin tool (LOCAL data): http://127.0.0.1:${port}`)
console.log(`Invite links will point at: ${appUrl}`)
