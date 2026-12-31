import { env } from 'cloudflare:test'
import jsQR from 'jsqr'
import { describe, expect, it } from 'vitest'
import { createAdminApp } from '../../admin/app'
import { qrMatrix } from '../../admin/qr'
import { call } from './helpers'
import { createHousehold } from '../../src/server/accounts'
import { seedAccounts } from '../../src/server/seed'
import { createSession } from '../../src/server/sessions'
import { memberOf, T0 } from './fixtures'

const APP_URL = 'https://family.example.workers.dev'
const base = 'http://127.0.0.1:8788'
const admin = () => createAdminApp(env.DB, { appUrl: APP_URL })
const get = (path: string, init: RequestInit = {}) => admin().request(`${base}${path}`, init)
const post = (path: string, fields: Record<string, string | string[]>, init: { headers?: Record<string, string> } = {}) => {
  const body = new URLSearchParams()
  for (const [k, v] of Object.entries(fields)) for (const x of Array.isArray(v) ? v : [v]) body.append(k, x)
  return admin().request(`${base}${path}`, {
    method: 'POST', body, redirect: 'manual',
    headers: { origin: base, 'content-type': 'application/x-www-form-urlencoded', ...init.headers },
  })
}
const codeIn = (html: string) => html.match(/[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{3}/)![0]
const joinWith = (code: string) =>
  call('/api/join', { method: 'POST', headers: { origin: 'http://localhost', 'content-type': 'application/json' }, body: JSON.stringify({ code, deviceLabel: 'x' }) })
const householdId = async (name: string) => (await env.DB.prepare('SELECT id FROM households WHERE name = ?').bind(name).first<{ id: string }>())!.id

describe('admin safety', () => {
  it('shows a LOCAL DATA banner', async () => {
    const html = await (await get('/')).text()
    expect(html).toContain('LOCAL DATA')
  })

  it('refuses requests addressed to any other host (DNS rebinding)', async () => {
    const res = await admin().request('http://evil.example:8788/', {})
    expect(res.status).toBe(403)
  })

  it('refuses form posts from another origin', async () => {
    const res = await post('/households', { name: 'X' }, { headers: { origin: 'https://evil.example' } })
    expect(res.status).toBe(403)
  })

  it('escapes names in pages', async () => {
    await post('/households', { name: '<script>alert(1)</script>' })
    const html = await (await get('/households')).text()
    expect(html).not.toContain('<script>alert(1)</script>')
    expect(html).toContain('&lt;script&gt;')
  })
})

describe('households and people', () => {
  it('creates and renames a household', async () => {
    await post('/households', { name: 'Beach house' })
    const id = await householdId('Beach house')
    await post(`/households/${id}/rename`, { name: 'Cabin' })
    expect(await (await get('/households')).text()).toContain('Cabin')
  })

  it('offers a Share via WhatsApp link whose message holds the join link, and nothing else secret', async () => {
    await seedAccounts(env.DB)
    const html = await (await post('/people', { name: 'Robin', households: ['h-home'] })).text()
    const code = codeIn(html)
    const href = html.match(/href="(https:\/\/wa\.me\/\?text=[^"]+)"/)![1].replaceAll('&amp;', '&')
    expect(html).toContain('Share via WhatsApp')
    const text = new URL(href).searchParams.get('text')!
    expect(text).toContain(`${APP_URL}/join#${code}`)
    expect(text).toContain('Robin')
  })

  it('creates a person and shows a code and QR that join the chosen households', async () => {
    await seedAccounts(env.DB)
    const res = await post('/people', { name: 'Robin', households: ['h-home', 'h-flat'] })
    expect(res.status).toBe(200)
    const html = await res.text()
    const code = codeIn(html)
    expect(html).toContain('<svg')
    expect(html).toContain(`${APP_URL}/join#${code}`)
    const joined = await joinWith(code)
    expect(joined.status).toBe(200)
    const { user } = (await joined.json()) as { user: { id: string } }
    expect(await memberOf(user.id)).toEqual(['h-flat', 'h-home'])
  })

  it('refuses to create a person with no household chosen, on the People page itself with the name kept and a clear message', async () => {
    await seedAccounts(env.DB)
    const res = await post('/people', { name: 'Robin' })
    expect(res.status).toBe(400)
    const html = await res.text()
    expect(html).toContain('Choose at least one household')
    expect(html).toContain('value="Robin"')
    expect(html).toContain('Create invite') // the form is still there to fix and resubmit
  })
  it('ticks the household for you when there is only one', async () => {
    await createHousehold(env.DB, 'Only home', T0)
    expect(await (await get('/people')).text()).toMatch(/type="checkbox" name="households" value="[^"]+" checked/)
  })

  it('removes a person and signs them out', async () => {
    await seedAccounts(env.DB)
    const token = await createSession(env.DB, { userId: 'u-mum', deviceLabel: 'x', build: 1, now: T0 })
    await post('/people/u-mum/remove', {})
    expect((await call('/api/me', { headers: { cookie: `session=${token}` } })).status).toBe(401)
  })

  it('adds an existing person to a household and removes them again', async () => {
    await seedAccounts(env.DB)
    await post('/people/u-dad/add-household', { household: 'h-flat' })
    expect(await memberOf('u-dad')).toEqual(['h-flat', 'h-home'])
    await post('/people/u-dad/remove-household', { household: 'h-flat' })
    expect(await memberOf('u-dad')).toEqual(['h-home'])
  })

  it('People page: removing from a household says "Remove", and adding is a labelled control in the Households column, not next to the action buttons', async () => {
    await seedAccounts(env.DB)
    const html = await (await get('/people')).text()
    expect(html).not.toContain('>×<')
    expect(html).toContain('>Remove</button>')
    const dad = html.split('<tr>').find((r) => r.includes('Dad'))!
    const [households, actions] = dad.split('</td><td>').slice(1)
    expect(households).toContain('Also add to')
    expect(households).toContain('Add to household')
    expect(actions).not.toContain('Add to household')
    expect(actions).toContain('New phone code')
  })

  it('issues a new-phone code for an existing person', async () => {
    await seedAccounts(env.DB)
    const html = await (await post('/people/u-sam/new-phone', {})).text()
    expect((await joinWith(codeIn(html))).status).toBe(200)
  })
})

describe('deleting a household', () => {
  it('offers delete only for a household with nobody in it', async () => {
    await seedAccounts(env.DB)
    const empty = await createHousehold(env.DB, 'Empty nest', T0)
    const html = await (await get('/households')).text()
    expect(html).toContain(`/households/${empty.id}/delete`)
    const homeId = await householdId('Our home')
    expect(html).not.toContain(`/households/${homeId}/delete`)
  })
  it('needs the name typed exactly, then removes it', async () => {
    const h = await createHousehold(env.DB, 'Empty nest', T0)
    const wrong = await post(`/households/${h.id}/delete`, { confirm: 'empty' })
    expect(wrong.status).toBe(400)
    expect(await env.DB.prepare('SELECT 1 FROM households WHERE id = ?').bind(h.id).first()).not.toBeNull()
    const ok = await post(`/households/${h.id}/delete`, { confirm: 'Empty nest' })
    expect(ok.status).toBe(303)
    expect(await env.DB.prepare('SELECT 1 FROM households WHERE id = ?').bind(h.id).first()).toBeNull()
  })
  it('refuses, with a readable message, when it still has people', async () => {
    await seedAccounts(env.DB)
    const homeId = await householdId('Our home')
    const res = await post(`/households/${homeId}/delete`, { confirm: 'Our home' })
    expect(res.status).toBe(400)
    expect(await res.text()).toMatch(/still has people/i)
    expect(await env.DB.prepare('SELECT 1 FROM households WHERE id = ?').bind(homeId).first()).not.toBeNull()
  })
})

describe('admin errors', () => {
  it('shows a readable page, not a crash, when a code cannot be issued', async () => {
    await seedAccounts(env.DB)
    await env.DB.prepare('INSERT INTO users (id, name, created_at) VALUES (?, ?, ?)').bind('u-empty', 'Empty', T0).run()
    const res = await post('/people/u-empty/new-phone', {})
    expect(res.status).toBe(400)
    expect(await res.text()).toMatch(/no household/i)
  })
})

describe('invites, devices and the test clock', () => {
  it('lists invite status and cancels an unused one', async () => {
    await seedAccounts(env.DB)
    const code = codeIn(await (await post('/people', { name: 'Robin', households: ['h-home'] })).text())
    expect(await (await get('/invites')).text()).toContain('pending')
    const id = (await env.DB.prepare('SELECT id FROM invites').first<{ id: string }>())!.id
    await post(`/invites/${id}/cancel`, {})
    expect(await (await get('/invites')).text()).toContain('cancelled')
    expect(await (await joinWith(code)).json()).toEqual({ error: 'cancelled' })
  })

  it('shows devices with build numbers and signs a person out', async () => {
    await seedAccounts(env.DB)
    const token = await createSession(env.DB, { userId: 'u-dad', deviceLabel: 'Dad phone', build: 42, now: T0 })
    const html = await (await get('/devices')).text()
    expect(html).toContain('Dad phone')
    expect(html).toContain('42')
    await post('/devices/u-dad/sign-out', {})
    expect((await call('/api/me', { headers: { cookie: `session=${token}` } })).status).toBe(401)
  })

  it('moves the test clock so a fresh invite looks expired', async () => {
    await seedAccounts(env.DB)
    const code = codeIn(await (await post('/people', { name: 'Robin', households: ['h-home'] })).text())
    await post('/clock', { days: '8' })
    expect(await (await joinWith(code)).json()).toEqual({ error: 'expired' })
    await post('/clock', { days: '0' })
    expect((await joinWith(code)).status).toBe(200)
  })
})

describe('qr code', () => {
  it('decodes to the join link on the app address, not the admin address', () => {
    const text = `${APP_URL}/join#K7QM-X2PA-R9T`
    const { size, modules } = qrMatrix(text)
    const scale = 6, quiet = 4
    const dim = (size + quiet * 2) * scale
    const rgba = new Uint8ClampedArray(dim * dim * 4).fill(255)
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (modules[y * size + x]) {
      for (let dy = 0; dy < scale; dy++) for (let dx = 0; dx < scale; dx++) {
        const i = (((y + quiet) * scale + dy) * dim + (x + quiet) * scale + dx) * 4
        rgba[i] = rgba[i + 1] = rgba[i + 2] = 0
      }
    }
    const out = jsQR(rgba, dim, dim)
    expect(out?.data).toBe(text)
    expect(out?.data).not.toContain('127.0.0.1')
  })
})

describe('minimum version page', () => {
  it('shows the current build and the minimum', async () => {
    await env.DB.prepare('UPDATE app_config SET current_build = 40, minimum_build = 10').run()
    const html = await (await get('/version')).text()
    expect(html).toContain('Current version')
    expect(html).toMatch(/Current version[^0-9]*40/)
    expect(html).toMatch(/Minimum version[^0-9]*10/)
  })

  it('sets the minimum', async () => {
    await env.DB.prepare('UPDATE app_config SET current_build = 40').run()
    const res = await post('/version', { minimum: '25' })
    expect(res.status).toBe(303)
    expect((await env.DB.prepare('SELECT minimum_build AS m FROM app_config').first<{ m: number }>())!.m).toBe(25)
  })

  it('refuses a minimum above the current build with a readable message', async () => {
    await env.DB.prepare('UPDATE app_config SET current_build = 40').run()
    const res = await post('/version', { minimum: '41' })
    expect(res.status).toBe(400)
    expect(await res.text()).toMatch(/higher than the current version/i)
    expect((await env.DB.prepare('SELECT minimum_build AS m FROM app_config').first<{ m: number }>())!.m).toBe(0)
  })

  it('is linked from the menu', async () => {
    expect(await (await get('/')).text()).toContain('href="/version"')
  })
})

describe('logs page', () => {
  const add = (id: string, userId: string, sessionId: string, build: number, event: string, level = 'warn', at = T0) =>
    env.DB.prepare('INSERT INTO logs (id, user_id, session_id, build_number, level, event, details, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(id, userId, sessionId, build, level, event, JSON.stringify({ status: 500 }), at).run()

  it('lists events with the person, device, build and time', async () => {
    await seedAccounts(env.DB)
    const token = await createSession(env.DB, { userId: 'u-sam', deviceLabel: 'iPhone (installed app)', build: 12, now: T0 })
    expect(token).toBeTruthy()
    const sid = (await env.DB.prepare("SELECT id FROM sessions WHERE user_id = 'u-sam'").first<{ id: string }>())!.id
    await add('l1', 'u-sam', sid, 12, 'sync.failed')
    const html = await (await get('/logs')).text()
    expect(html).toContain('Sam')
    expect(html).toContain('iPhone (installed app)')
    expect(html).toContain('sync.failed')
    expect(html).toContain('>12<')
    expect(html).toContain('status')
  })

  it('filters by person and by build', async () => {
    await seedAccounts(env.DB)
    await add('l1', 'u-sam', 's1', 12, 'sync.failed')
    await add('l2', 'u-dad', 's2', 13, 'client.error', 'error')
    const dad = await (await get('/logs?person=u-dad')).text()
    expect(dad).toContain('client.error')
    expect(dad).not.toContain('sync.failed')
    const build12 = await (await get('/logs?build=12')).text()
    expect(build12).toContain('sync.failed')
    expect(build12).not.toContain('client.error')
  })

  it('escapes what a device sent', async () => {
    await seedAccounts(env.DB)
    await env.DB.prepare('INSERT INTO logs (id, user_id, level, event, details, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .bind('x', 'u-sam', 'warn', 'a.b', JSON.stringify({ why: '<script>alert(1)</script>' }), T0).run()
    const html = await (await get('/logs')).text()
    expect(html).not.toContain('<script>alert(1)')
    expect(html).toContain('&lt;script&gt;')
  })

  it('is linked from the menu', async () => {
    expect(await (await get('/')).text()).toContain('href="/logs"')
  })
})
