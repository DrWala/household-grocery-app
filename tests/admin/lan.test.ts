import { describe, expect, it } from 'vitest'
import { defaultAppUrl, lanAddress } from '../../scripts/lan'

const nic = (address: string, o: { internal?: boolean; family?: string } = {}) => ({ address, family: o.family ?? 'IPv4', internal: o.internal ?? false })

describe('the address invite links use', () => {
  it('is the first non-internal IPv4 address of this computer', () => {
    expect(lanAddress({ lo0: [nic('127.0.0.1', { internal: true })], en0: [nic('fe80::1', { family: 'IPv6' }), nic('192.168.1.20')] } as never)).toBe('192.168.1.20')
  })
  it('is undefined when there is no network', () => {
    expect(lanAddress({ lo0: [nic('127.0.0.1', { internal: true })] } as never)).toBeUndefined()
  })
  it('makes the dev app address from it, falling back to localhost', () => {
    expect(defaultAppUrl('192.168.1.20')).toBe('http://192.168.1.20:5173')
    expect(defaultAppUrl(undefined)).toBe('http://localhost:5173')
  })
})
