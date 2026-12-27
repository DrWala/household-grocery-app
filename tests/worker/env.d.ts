import type { D1Migration } from 'cloudflare:test'

declare global {
  namespace Cloudflare {
    interface Env {
      DB: D1Database
      ASSETS: Fetcher
      APP_URL: string
      DEV_INSECURE_COOKIES?: string
      TEST_MIGRATIONS: D1Migration[]
    }
  }
}
