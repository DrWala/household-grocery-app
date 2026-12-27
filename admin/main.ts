import './devtools.ts'
import { openLocalDb } from '../scripts/local-db.ts'
import { createAdminApp } from './app.ts'
import { listenLocal } from './listen.ts'

// Invite links and QR codes always use the app's address, never this tool's. For a phone, run:
//   APP_URL=http://<this computer's address>:4173 npm run admin
const appUrl = process.env.APP_URL ?? 'http://localhost:5173'
const { db } = await openLocalDb()
const { port } = await listenLocal(createAdminApp(db, { appUrl }).fetch, Number(process.env.ADMIN_PORT ?? 8788))
console.log(`Admin tool (LOCAL data): http://127.0.0.1:${port}`)
console.log(`Invite links will point at: ${appUrl}`)
