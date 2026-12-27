import { describe, expect, it } from 'vitest'
import { generateInviteCode, generateSessionToken, normalizeCode, sha256Hex } from '../../src/server/crypto'

const CODE = /^[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{3}$/

describe('generateInviteCode', () => {
  it('uses only unambiguous characters in the XXXX-XXXX-XXX format', () => {
    for (let i = 0; i < 1000; i++) expect(generateInviteCode()).toMatch(CODE)
  })
  it('does not repeat across 1000 samples', () => {
    expect(new Set(Array.from({ length: 1000 }, generateInviteCode)).size).toBe(1000)
  })
})

describe('normalizeCode', () => {
  it('ignores case, spaces and hyphens', () => {
    expect(normalizeCode(' abcd-efgh-jkm ')).toBe('ABCDEFGHJKM')
    expect(normalizeCode('abcd efgh jkm')).toBe('ABCDEFGHJKM')
  })
  it.each(['O', '0', 'I', 'L', '1'])('rejects the ambiguous character %s', (c) => {
    expect(normalizeCode(`ABCD-EFGH-JK${c}`)).toBeNull()
  })
  it('rejects the wrong length', () => {
    expect(normalizeCode('ABCD-EFGH')).toBeNull()
    expect(normalizeCode('ABCD-EFGH-JKMN')).toBeNull()
    expect(normalizeCode('')).toBeNull()
  })
  it('round-trips a generated code', () => {
    const c = generateInviteCode()
    expect(normalizeCode(c)).toBe(c.replaceAll('-', ''))
  })
})

describe('generateSessionToken', () => {
  it('is 32 random bytes in base64url', () => {
    const t = generateSessionToken()
    expect(t).toMatch(/^[A-Za-z0-9_-]{43}$/)
    const bin = atob(t.replaceAll('-', '+').replaceAll('_', '/') + '=')
    expect(bin.length).toBe(32)
    expect(generateSessionToken()).not.toBe(t)
  })
})

describe('sha256Hex', () => {
  it('matches the known test vector', async () => {
    expect(await sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
  })
})
