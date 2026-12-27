import { afterEach, expect, it } from 'vitest'
import { now, setClientClockOffset } from '../../src/shared/clock'

afterEach(() => setClientClockOffset(0))

it('now() follows Date.now() by default', () => {
  expect(Math.abs(now() - Date.now())).toBeLessThan(50)
})

it('now() moves forward with the dev offset', () => {
  setClientClockOffset(7 * 24 * 60 * 60 * 1000)
  expect(now() - Date.now()).toBeGreaterThan(6.9 * 24 * 60 * 60 * 1000)
})
