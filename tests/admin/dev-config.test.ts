import { expect, it } from 'vitest'
import { devWorkerConfig } from '../../scripts/dev-config'

it('the dev server (reachable from a phone over plain http) allows non-Secure cookies', () => {
  const out = devWorkerConfig('serve')!({ vars: { APP_URL: 'http://localhost:5173' } } as never) as { vars: Record<string, string> }
  expect(out.vars).toEqual({ APP_URL: 'http://localhost:5173', DEV_INSECURE_COOKIES: '1' })
})

it('builds, previews and deploys never get the switch from here', () => {
  expect(devWorkerConfig('build')).toBeUndefined()
})
