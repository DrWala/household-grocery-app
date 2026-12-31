import { describe, expect, it } from 'vitest'
import { showsTabs } from '../../src/client/tabs'

describe('which screens show the bottom tab bar', () => {
  it('hides it where the screen has its own Done or Clear bar, so small phones keep the room', () => {
    expect(showsTabs(['need', 'p1'])).toBe(false)
    expect(showsTabs(['need'])).toBe(false)
    expect(showsTabs(['place', 'p1', 'finish'])).toBe(false)
  })
  it('hides it on every screen below the three main ones, which have their own Back button', () => {
    for (const p of [['place', 'p1'], ['recent'], ['diagnostics']]) expect(showsTabs(p)).toBe(false)
    expect(showsTabs(['inventory'], true)).toBe(false) // the new-item form opened from a list
  })
  it('keeps it on Lists, Inventory and Settings', () => {
    for (const p of [[], ['inventory'], ['settings']]) expect(showsTabs(p)).toBe(true)
  })
})
