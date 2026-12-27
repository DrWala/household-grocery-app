import { networkInterfaces } from 'node:os'
import { Hono } from 'hono'
import { afterEach, expect, it } from 'vitest'
import { listenLocal } from '../../admin/listen'

let close: (() => void) | undefined
afterEach(() => close?.())

it('binds to 127.0.0.1 only', async () => {
  const app = new Hono().get('/', (c) => c.text('ok'))
  const s = await listenLocal(app.fetch, 0)
  close = s.close
  expect(s.address).toBe('127.0.0.1')
  expect(await (await fetch(`http://127.0.0.1:${s.port}/`)).text()).toBe('ok')

  // Reaching it through the computer's network address must fail.
  const lan = Object.values(networkInterfaces()).flat().find((i) => i && i.family === 'IPv4' && !i.internal)
  if (lan) await expect(fetch(`http://${lan.address}:${s.port}/`)).rejects.toThrow()
})
