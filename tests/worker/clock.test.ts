import { env } from 'cloudflare:test'
import { describe, expect, it } from 'vitest'
import { serverNow, setClockOffset } from '../../src/server/clock'
import { call } from './helpers'

const DAY = 24 * 60 * 60 * 1000

describe('server clock', () => {
  it('follows the real clock when no offset is set', async () => {
    const before = Date.now()
    const t = await serverNow(env.DB)
    expect(t).toBeGreaterThanOrEqual(before)
    expect(t).toBeLessThan(before + 1000)
  })

  it('moves forward by the offset stored in app_config', async () => {
    await setClockOffset(env.DB, 8 * DAY)
    const t = await serverNow(env.DB)
    expect(Math.abs(t - (Date.now() + 8 * DAY))).toBeLessThan(1000)
  })

  it('is what /api/time reports', async () => {
    await setClockOffset(env.DB, 2 * DAY)
    const body = (await (await call('/api/time')).json()) as { now: number }
    expect(Math.abs(body.now - (Date.now() + 2 * DAY))).toBeLessThan(1000)
  })
})
