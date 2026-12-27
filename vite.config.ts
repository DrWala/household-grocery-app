import { execSync } from 'node:child_process'
import { cloudflare } from '@cloudflare/vite-plugin'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

/** Build numbers only ever go up: one per commit. */
const buildNumber = (() => {
  try { return Number(execSync('git rev-list --count HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim()) || 0 } catch { return 0 }
})()

// https://vite.dev/config/
export default defineConfig(({ mode }) => ({
  // Development-only code (test clock, insecure-cookie switch) is compiled out of `--mode production` builds.
  define: { __DEV_TOOLS__: JSON.stringify(mode !== 'production'), __BUILD_NUMBER__: JSON.stringify(buildNumber) },
  plugins: [react(), cloudflare()],
}))
