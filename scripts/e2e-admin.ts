import { spawn } from 'node:child_process'

// The admin tool for browser tests: same throwaway database, invite links pointing at the test app.
spawn('npx', ['tsx', 'admin/main.ts'], {
  stdio: 'inherit',
  env: { ...process.env, LOCAL_STATE_DIR: '.wrangler/e2e', APP_URL: 'http://localhost:4173', ADMIN_PORT: '8789' },
})
