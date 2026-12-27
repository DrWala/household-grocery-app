import { env } from 'cloudflare:test'
import { describe, expect, it } from 'vitest'
import { getCurrentBuild, getMinimumBuild, setCurrentBuild, setMinimumBuild } from '../../src/server/sync/config'

describe('minimum build', () => {
  it('starts at zero, so every app version may receive data', async () => {
    expect(await getMinimumBuild(env.DB)).toBe(0)
    expect(await getCurrentBuild(env.DB)).toBe(0)
  })

  it('can be set up to the current build', async () => {
    await setCurrentBuild(env.DB, 40)
    await setMinimumBuild(env.DB, 40, await getCurrentBuild(env.DB))
    expect(await getMinimumBuild(env.DB)).toBe(40)
    await setMinimumBuild(env.DB, 12, 40)
    expect(await getMinimumBuild(env.DB)).toBe(12)
  })

  it('refuses a minimum above the current build, which would lock everyone out', async () => {
    await expect(setMinimumBuild(env.DB, 41, 40)).rejects.toThrow(/higher than the current version/i)
    expect(await getMinimumBuild(env.DB)).toBe(0)
  })

  it('refuses nonsense', async () => {
    for (const bad of [-1, 1.5, Number.NaN]) await expect(setMinimumBuild(env.DB, bad, 40)).rejects.toThrow()
  })
})
