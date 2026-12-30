/**
 * The dev server (`npm run dev`) listens on the home network so a phone can use it, over plain http.
 * Browsers drop Secure cookies on plain http, so the dev server alone turns the development-only switch on.
 * Builds (including previews and deploys) never get it from here, and production builds ignore it anyway.
 */
export function devWorkerConfig(command: 'serve' | 'build') {
  if (command !== 'serve') return undefined
  return <C extends { vars?: object }>(config: C) => ({ vars: { ...config.vars, DEV_INSECURE_COOKIES: '1' } })
}
