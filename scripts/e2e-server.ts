import { execFileSync, spawn } from 'node:child_process'

// Starts the app for browser tests on a throwaway database. Playwright runs this and waits for the port.
const env = { ...process.env, LOCAL_STATE_DIR: '.wrangler/e2e' }
const run = (cmd: string, args: string[]) => execFileSync(cmd, args, { stdio: 'inherit', env })

run('npx', ['tsx', 'scripts/reset-db.ts'])
run('npx', ['tsx', 'scripts/seed.ts'])
// Development-mode build: the test clock and its switch exist, as they do for `npm run dev`.
run('npx', ['vite', 'build', '--mode', 'e2e', '--logLevel', 'error'])
spawn('npx', ['vite', 'preview', '--port', '4173', '--strictPort'], { stdio: 'inherit', env })
