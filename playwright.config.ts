import { defineConfig, devices } from '@playwright/test'

// Tests run against a production-style build served locally (never the hot-reload server).
export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: false,
  workers: 1,
  reporter: 'list',
  use: { baseURL: 'http://localhost:4173' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: 'npx vite build --mode production && npx vite preview --port 4173 --strictPort',
    url: 'http://localhost:4173/api/health',
    timeout: 120_000,
    reuseExistingServer: false,
  },
})
