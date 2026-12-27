import { expect, it, vi } from 'vitest'
import { newId } from '../../src/shared/ids'

it('newId makes a UUID v4 without randomUUID', () => {
  const spy = vi.spyOn(crypto, 'randomUUID')
  const id = newId()
  expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
  expect(spy).not.toHaveBeenCalled()
  expect(new Set(Array.from({ length: 500 }, newId)).size).toBe(500)
})
