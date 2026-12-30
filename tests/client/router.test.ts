import { beforeEach, describe, expect, it } from 'vitest'
import { go, replace } from '../../src/client/router'

beforeEach(() => { location.hash = '' })

describe('replace', () => {
  it('changes the address without adding a history entry, unlike go', () => {
    const before = history.length
    go('place/p1')
    expect(location.hash).toBe('#/place/p1')
    expect(history.length).toBe(before + 1)
    replace('need/p1?shop=s1')
    expect(location.hash).toBe('#/need/p1?shop=s1')
    expect(history.length).toBe(before + 1)
  })
})
