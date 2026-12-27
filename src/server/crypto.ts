import { ALPHABET, CODE_LENGTH, normalizeCode } from '../shared/code'

export { normalizeCode }
const LIMIT = 256 - (256 % ALPHABET.length) // bytes at or above this are rejected so every symbol is equally likely

/** A random invite code such as `K7QM-X2PA-R9T`. */
export function generateInviteCode(): string {
  let out = ''
  while (out.length < CODE_LENGTH) {
    for (const b of crypto.getRandomValues(new Uint8Array(16))) {
      if (b < LIMIT && out.length < CODE_LENGTH) out += ALPHABET[b % ALPHABET.length]
    }
  }
  return `${out.slice(0, 4)}-${out.slice(4, 8)}-${out.slice(8)}`
}

/** 256 random bits as base64url. */
export function generateSessionToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32))
  return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
}

export async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input))
  return Array.from(new Uint8Array(digest), (x) => x.toString(16).padStart(2, '0')).join('')
}
