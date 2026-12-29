const ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyz'

/**
 * A sort key that comes after `last`, for putting new things at the bottom of a list.
 * Two phones adding at once may pick the same key; lists break such ties by id.
 */
export function positionAfter(last?: string): string {
  if (!last) return 'a'
  const i = ALPHABET.indexOf(last[last.length - 1])
  if (i >= 0 && i < ALPHABET.length - 1) return last.slice(0, -1) + ALPHABET[i + 1]
  return last + 'a'
}

export const byPosition = <T extends { position?: unknown; id: string }>(a: T, b: T): number =>
  String(a.position ?? '').localeCompare(String(b.position ?? ''), 'en') || a.id.localeCompare(b.id, 'en')
