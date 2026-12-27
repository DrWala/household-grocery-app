// 31 symbols: A-Z without I, L, O, plus 2-9. Eleven symbols give about 54 bits.
export const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
export const CODE_LENGTH = 11

/** Upper-cases and strips spaces and hyphens. Returns null if the result cannot be a valid code. */
export function normalizeCode(input: string): string | null {
  const s = input.toUpperCase().replace(/[\s-]/g, '')
  if (s.length !== CODE_LENGTH) return null
  for (const ch of s) if (!ALPHABET.includes(ch)) return null
  return s
}
