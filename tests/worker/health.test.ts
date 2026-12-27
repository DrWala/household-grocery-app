import { expect, it } from 'vitest'
import { call } from './helpers'

it('GET /api/health returns ok', async () => {
  const res = await call('/api/health')
  expect(res.status).toBe(200)
  expect(await res.json()).toEqual({ ok: true })
})
