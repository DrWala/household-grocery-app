import { execFileSync } from 'node:child_process'
import { rmSync } from 'node:fs'

// Local only: wipe the local D1 state and re-apply every migration.
rmSync('.wrangler/state/v3/d1', { recursive: true, force: true })
execFileSync('npx', ['wrangler', 'd1', 'migrations', 'apply', 'DB', '--local'], { stdio: 'inherit' })
console.log('Local database reset. Run `npm run db:seed` to load sample data.')
