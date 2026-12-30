import { defineConfig, devices } from '@playwright/test'

// Tests run against a built app served locally (never the hot-reload server), on a throwaway database.
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 120_000, // a whole shopping trip with two phones takes a while
  fullyParallel: false,
  workers: 1,
  reporter: 'list',
  use: { baseURL: 'http://localhost:4173' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: [
    { command: 'npx tsx scripts/e2e-server.ts', url: 'http://localhost:4173/api/health', timeout: 180_000, reuseExistingServer: false },
    { command: 'npx tsx scripts/e2e-admin.ts', url: 'http://127.0.0.1:8789/', timeout: 60_000, reuseExistingServer: false },
  ],
})
