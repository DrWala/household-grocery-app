import { execSync } from 'node:child_process'
import { cloudflare } from '@cloudflare/vite-plugin'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'
import { defineConfig } from 'vite'
import { devWorkerConfig } from './scripts/dev-config.ts'

/** Build numbers only ever go up: one per commit. */
const buildNumber = (() => {
  try { return Number(execSync('git rev-list --count HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim()) || 0 } catch { return 0 }
})()

// https://vite.dev/config/
export default defineConfig(({ mode, command }) => ({
  // Development-only code (test clock, insecure-cookie switch) is compiled out of `--mode production` builds.
  define: { __DEV_TOOLS__: JSON.stringify(mode !== 'production'), __BUILD_NUMBER__: JSON.stringify(buildNumber) },
  plugins: [
    react(),
    // Tests set LOCAL_STATE_DIR so they use their own throwaway database.
    cloudflare({ persistState: process.env.LOCAL_STATE_DIR ? { path: process.env.LOCAL_STATE_DIR } : undefined, config: devWorkerConfig(command) }),
    VitePWA({
      // A new version installs in the background and takes over the next time the app is opened.
      registerType: 'prompt',
      manifest: {
        name: 'Household Grocery',
        short_name: 'Groceries',
        description: 'Shared shopping lists for the household',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        background_color: '#f6f5f1',
        theme_color: '#1f6f54',
        icons: [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: { navigateFallback: '/index.html', navigateFallbackDenylist: [/^\/api\//], globPatterns: ['**/*.{js,css,html,svg,png,webmanifest}'] },
    }),
  ],
}))
