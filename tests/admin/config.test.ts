import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'

// wrangler.jsonc allows comments; strip whole-line ones before parsing.
const config = JSON.parse(readFileSync('wrangler.jsonc', 'utf8').split('\n').filter((l) => !l.trim().startsWith('//')).join('\n'))

it('production configuration never turns off Secure cookies', () => {
  expect(config.vars.DEV_INSECURE_COOKIES).toBeUndefined()
})

it('the phone environment (plain http on the home network) turns the switch on, and keeps the same database and assets', () => {
  expect(config.env.phone.vars.DEV_INSECURE_COOKIES).toBe('1')
  expect(config.env.phone.d1_databases).toEqual(config.d1_databases)
  expect(config.env.phone.assets).toEqual(config.assets)
})
