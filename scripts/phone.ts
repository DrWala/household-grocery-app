import { execFileSync, spawn } from 'node:child_process'
import { networkInterfaces } from 'node:os'

// Serves a build over plain http on the home network so real phones can try it while connected.
// Plain http gives phones no service worker, so install and offline are checked later (Phase 6).
const PORT = 4173
const lan = Object.values(networkInterfaces()).flat().find((i) => i && i.family === 'IPv4' && !i.internal)?.address ?? '<this computer>'
const env = { ...process.env, CLOUDFLARE_ENV: 'phone' }

console.log('Building (development mode, LOCAL database)…')
execFileSync('npx', ['vite', 'build', '--mode', 'phone', '--logLevel', 'error'], { stdio: 'inherit', env })

console.log(`
Phone address:  http://${lan}:${PORT}
Invite links:   APP_URL=http://${lan}:${PORT} npm run admin     (in another terminal)
Sample data:    npm run db:seed
`)
spawn('npx', ['vite', 'preview', '--host', '--port', String(PORT), '--strictPort'], { stdio: 'inherit', env })
