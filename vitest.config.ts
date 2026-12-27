import path from 'node:path'
import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-plugin'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

export default defineConfig(async () => {
  const migrations = await readD1Migrations(path.join(import.meta.dirname, 'migrations'))
  return {
    test: {
      projects: [
        {
          plugins: [
            cloudflareTest({
              wrangler: { configPath: './wrangler.jsonc' },
              miniflare: { bindings: { TEST_MIGRATIONS: migrations } },
            }),
          ],
          define: { __DEV_TOOLS__: 'true' },
          test: {
            name: 'worker',
            include: ['tests/worker/**/*.test.ts'],
            setupFiles: ['tests/worker/setup.ts'],
          },
        },
        {
          plugins: [react()],
          define: { __DEV_TOOLS__: 'true', __BUILD_NUMBER__: '0' },
          test: { name: 'client', include: ['tests/client/**/*.test.{ts,tsx}'], environment: 'jsdom', setupFiles: ['tests/client/setup.ts'] },
        },
        {
          define: { __DEV_TOOLS__: 'true' },
          test: { name: 'node', include: ['tests/admin/**/*.test.ts'], environment: 'node' },
        },
      ],
    },
  }
})
