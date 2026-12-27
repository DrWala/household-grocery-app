/** Rules for what may be logged, shared so the phone and the server agree. */
export const LABEL = /^[a-z0-9_.:-]{1,60}$/
const INVITE_SHAPE = /[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{3}/
const TOKEN_SHAPE = /^[A-Za-z0-9_\-+/=]{32,}$/

export type Details = Record<string, string | number | boolean>

/** Keeps only plain labels and short values; anything that looks like an invite code or a token is dropped. */
export function cleanDetails(details: unknown): Details {
  const out: Details = {}
  if (typeof details !== 'object' || details === null || Array.isArray(details)) return out
  for (const [k, v] of Object.entries(details)) {
    if (!LABEL.test(k)) continue
    if (typeof v === 'number' && Number.isFinite(v)) out[k] = v
    else if (typeof v === 'boolean') out[k] = v
    else if (typeof v === 'string') {
      const s = v.slice(0, 200)
      if (INVITE_SHAPE.test(s) || TOKEN_SHAPE.test(s)) continue
      out[k] = s
    }
  }
  return out
}
