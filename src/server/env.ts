/** Bindings and variables the Worker receives. Also used by the local admin tool. */
export type Env = {
  DB: D1Database
  ASSETS: Fetcher
  /** Public address of the app; used for invite links and QR codes. */
  APP_URL: string
  /** Development only: '1' drops the Secure cookie flag (for plain http on a phone). */
  DEV_INSECURE_COOKIES?: string
}
