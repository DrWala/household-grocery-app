import { execSync, spawn } from 'node:child_process'

const build = Number(execSync('git rev-list --count HEAD').toString().trim()) || 0

// The admin tool for browser tests: same throwaway database, invite links pointing at the test app.
spawn('npx', ['tsx', 'admin/main.ts'], {
  stdio: 'inherit',
  env: { ...process.env, LOCAL_STATE_DIR: '.wrangler/e2e', APP_URL: 'http://localhost:4173', ADMIN_PORT: '8789', CURRENT_BUILD: String(build + 1000) },
})
