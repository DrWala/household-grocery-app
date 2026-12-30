import { describe, expect, it } from 'vitest'
import { showsTabs } from '../../src/client/tabs'

describe('which screens show the bottom tab bar', () => {
  it('hides it where the screen has its own Done or Clear bar, so small phones keep the room', () => {
    expect(showsTabs(['need', 'p1'])).toBe(false)
    expect(showsTabs(['need'])).toBe(false)
    expect(showsTabs(['place', 'p1', 'finish'])).toBe(false)
  })
  it('keeps it everywhere else', () => {
    for (const p of [[], ['place', 'p1'], ['inventory'], ['settings'], ['recent'], ['diagnostics']]) expect(showsTabs(p)).toBe(true)
  })
})
