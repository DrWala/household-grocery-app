import { cloudflare } from '@cloudflare/vite-plugin'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig(({ mode }) => ({
  // Development-only code (test clock, insecure-cookie switch) is compiled out of `--mode production` builds.
  define: { __DEV_TOOLS__: JSON.stringify(mode !== 'production') },
  plugins: [react(), cloudflare()],
}))
