export type Household = { id: string; name: string }
export type Me = { user: { id: string; name: string }; households: Household[] }
export type JoinFailure = 'invalid' | 'used' | 'expired' | 'cancelled' | 'rate_limited' | 'offline' | 'server_error'

const headers = { 'content-type': 'application/json', 'x-build': String(__BUILD_NUMBER__) }

/** `null` means not logged in; a thrown error means the server could not be reached. */
export async function fetchMe(): Promise<Me | null> {
  const res = await fetch('/api/me', { headers: { 'x-build': headers['x-build'] }, credentials: 'same-origin' })
  if (res.status === 401) return null
  if (!res.ok) throw new Error(`me failed: ${res.status}`)
  return (await res.json()) as Me
}

export async function joinWithCode(code: string): Promise<{ ok: true; me: Me } | { ok: false; reason: JoinFailure }> {
  let res: Response
  try {
    res = await fetch('/api/join', { method: 'POST', headers, credentials: 'same-origin', body: JSON.stringify({ code, deviceLabel: deviceLabel() }) })
  } catch {
    return { ok: false, reason: 'offline' }
  }
  if (res.ok) return { ok: true, me: (await res.json()) as Me }
  if (res.status >= 500) return { ok: false, reason: 'server_error' }
  const body = (await res.json().catch(() => ({}))) as { error?: string }
  const known: JoinFailure[] = ['invalid', 'used', 'expired', 'cancelled', 'rate_limited']
  return { ok: false, reason: known.find((k) => k === body.error) ?? 'invalid' }
}

export async function logout(): Promise<void> {
  await fetch('/api/logout', { method: 'POST', headers, credentials: 'same-origin' }).catch(() => {})
}

/** A short, human label for the admin's device list. No personal data. */
export function deviceLabel(): string {
  const ua = navigator.userAgent
  const kind = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android phone' : /Macintosh/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows PC' : 'Browser'
  const standalone = window.matchMedia?.('(display-mode: standalone)').matches ? ' (installed app)' : ''
  return `${kind}${standalone}`
}
