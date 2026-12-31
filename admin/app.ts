import { Hono } from 'hono'
import {
  addToHousehold, createHousehold, createPerson, deleteHousehold, issueNewPhoneCode, listDevices, removeFromHousehold,
  removePerson, renameHousehold, signOutEverywhere,
} from '../src/server/accounts'
import { serverNow, setClockOffset } from '../src/server/clock'
import { cancelInvite } from '../src/server/invites'
import { getCurrentBuild, getMinimumBuild, setMinimumBuild } from '../src/server/sync/config'
import { listHouseholds, listInvites, listLogs, listPeople } from './queries'
import { qrSvg } from './qr'
import { esc, layout, when } from './views'

const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost'])

/** The admin tool as a plain web app, so tests can drive it without a network. */
export function createAdminApp(db: D1Database, opts: { appUrl: string }) {
  const app = new Hono()
  const page = (title: string, body: string) => layout(title, body, __DEV_TOOLS__)

  // Only this computer may talk to it, and only from its own pages.
  app.use('*', async (c, next) => {
    const url = new URL(c.req.url)
    if (!LOCAL_HOSTS.has(url.hostname)) return c.text('Forbidden', 403)
    if (c.req.method !== 'GET' && c.req.header('origin') !== url.origin) return c.text('Forbidden', 403)
    await next()
  })

  const inviteView = (title: string, person: string, code: string, expiresAt: number) => {
    const link = `${opts.appUrl}/join#${code}`
    return page(title, `<div class="card"><p>For <b>${esc(person)}</b>. Shown once: only a hash is stored.</p>
<p class="code">${esc(code)}</p><p>Link: <a href="${esc(link)}">${esc(link)}</a></p>
<p><a class="btn" href="${esc(`https://wa.me/?text=${encodeURIComponent(`Hi ${person}, here is your link to join our household grocery lists: ${link}`)}`)}" target="_blank" rel="noopener">Share via WhatsApp</a></p>
<p>${qrSvg(link)}</p><p class="muted">Expires ${esc(when(expiresAt))}. Single use.</p></div><p><a href="/people">Back to people</a></p>`)
  }

  app.get('/', (c) => c.html(page('Admin', `<p>Manage households, people and invites on this computer.</p>
<ul><li><a href="/households">Households</a></li><li><a href="/people">People</a></li><li><a href="/invites">Invites</a></li><li><a href="/devices">Devices</a></li><li><a href="/logs">Logs</a></li><li><a href="/version">Minimum version</a></li></ul>`)))

  // Households
  app.get('/households', async (c) => {
    const rows = (await listHouseholds(db)).map((h) => `<tr><td>${esc(h.name)}</td><td>${h.members}</td><td>
<form class="inline" method="post" action="/households/${esc(h.id)}/rename"><input name="name" value="${esc(h.name)}" required> <button>Rename</button></form>
${h.members === 0
    ? `<form class="inline" method="post" action="/households/${esc(h.id)}/delete"><input name="confirm" placeholder="Type its name to delete" required> <button>Delete household</button></form>`
    : '<span class="muted">Remove its people to delete it</span>'}</td></tr>`).join('')
    return c.html(page('Households', `<table><tr><th>Name</th><th>People</th><th></th></tr>${rows}</table>
<form method="post" action="/households"><input name="name" placeholder="New household name" required> <button>Create household</button></form>`))
  })
  app.post('/households', async (c) => {
    const f = await c.req.parseBody()
    await createHousehold(db, String(f.name ?? '').trim(), await serverNow(db))
    return c.redirect('/households', 303)
  })
  app.post('/households/:id/delete', async (c) => {
    const id = c.req.param('id')
    const name = (await db.prepare('SELECT name FROM households WHERE id = ?').bind(id).first<{ name: string }>())?.name
    const typed = String((await c.req.parseBody()).confirm ?? '').trim()
    const stop = (message: string) => c.html(page('Cannot delete', `<p>${esc(message)}</p><p><a href="/households">Back</a></p>`), 400)
    if (name === undefined) return stop('That household does not exist.')
    if (typed !== name) return stop(`Not deleted: the name you typed does not match "${name}".`)
    try { await deleteHousehold(db, id, await serverNow(db)) } catch (e) { return stop(e instanceof Error ? e.message : 'Could not delete it.') }
    return c.redirect('/households', 303)
  })
  app.post('/households/:id/rename', async (c) => {
    await renameHousehold(db, c.req.param('id'), String((await c.req.parseBody()).name ?? '').trim())
    return c.redirect('/households', 303)
  })

  // People
  const peoplePage = async (notice = '', typedName = ''): Promise<string> => {
    const hs = await listHouseholds(db)
    const people = (await listPeople(db)).filter((p) => !p.removedAt)
    const rows = people.map((p) => {
      const others = hs.filter((h) => !p.households.some((x) => x.id === h.id))
      return `<tr><td>${esc(p.name)}</td><td>${p.households.map((h) => `${esc(h.name)} <form class="inline" method="post" action="/people/${esc(p.id)}/remove-household"><input type="hidden" name="household" value="${esc(h.id)}"><button title="Remove from ${esc(h.name)}">Remove</button></form>`).join('<br>') || '<span class="muted">none yet</span>'}
${others.length ? `<form class="add-to" method="post" action="/people/${esc(p.id)}/add-household"><label>Also add to <select name="household">${others.map((h) => `<option value="${esc(h.id)}">${esc(h.name)}</option>`).join('')}</select></label> <button>Add to household</button></form>` : ''}</td><td>
<form class="inline" method="post" action="/people/${esc(p.id)}/new-phone"><button>New phone code</button></form>
<form class="inline" method="post" action="/people/${esc(p.id)}/sign-out"><button>Sign out everywhere</button></form>
<form class="inline" method="post" action="/people/${esc(p.id)}/remove" onsubmit="return confirm('Remove ${esc(p.name)} and sign them out?')"><button>Remove person</button></form></td></tr>`
    }).join('')
    const only = hs.length === 1 // one household: no need to make anyone tick it
    const boxes = hs.map((h) => `<label><input type="checkbox" name="households" value="${esc(h.id)}"${only ? ' checked' : ''}> ${esc(h.name)}</label>`).join(' ')
    return page('People', `${notice ? `<p class="notice" role="alert">${esc(notice)}</p>` : ''}<table><tr><th>Name</th><th>Households</th><th>Actions</th></tr>${rows}</table>
<div class="card"><h2>Invite a new person</h2><form method="post" action="/people"><input name="name" placeholder="Name" value="${esc(typedName)}" required><p>${boxes}</p><button>Create invite</button></form></div>`)
  }
  app.get('/people', async (c) => c.html(await peoplePage()))
  app.post('/people', async (c) => {
    const f = await c.req.parseBody({ all: true })
    const ids = ([] as unknown[]).concat(f.households ?? []).map(String)
    const name = String(f.name ?? '').trim()
    if (!name) return c.html(await peoplePage('Enter a name.', name), 400)
    if (ids.length === 0) return c.html(await peoplePage('Choose at least one household for them to join.', name), 400)
    const { invite } = await createPerson(db, { name, householdIds: ids, now: await serverNow(db) })
    return c.html(inviteView('Invite created', name, invite.code, invite.expiresAt))
  })
  app.post('/people/:id/add-household', async (c) => {
    await addToHousehold(db, c.req.param('id'), String((await c.req.parseBody()).household), await serverNow(db))
    return c.redirect('/people', 303)
  })
  app.post('/people/:id/remove-household', async (c) => {
    await removeFromHousehold(db, c.req.param('id'), String((await c.req.parseBody()).household), await serverNow(db))
    return c.redirect('/people', 303)
  })
  app.post('/people/:id/remove', async (c) => {
    await removePerson(db, c.req.param('id'), await serverNow(db))
    return c.redirect('/people', 303)
  })
  app.post('/people/:id/sign-out', async (c) => {
    await signOutEverywhere(db, c.req.param('id'), await serverNow(db))
    return c.redirect('/devices', 303)
  })
  app.post('/people/:id/new-phone', async (c) => {
    const id = c.req.param('id')
    const name = (await db.prepare('SELECT name FROM users WHERE id = ?').bind(id).first<{ name: string }>())?.name ?? 'Unknown'
    try {
      const inv = await issueNewPhoneCode(db, id, await serverNow(db))
      return c.html(inviteView('New phone code', name, inv.code, inv.expiresAt))
    } catch (e) {
      return c.html(page('Cannot issue a code', `<p>${esc(e instanceof Error ? e.message : 'Something went wrong.')}</p><p><a href="/people">Back to people</a></p>`), 400)
    }
  })

  // Invites
  app.get('/invites', async (c) => {
    const rows = (await listInvites(db, await serverNow(db))).map((i) => `<tr><td>${esc(i.person)}</td><td>${esc(i.households.join(', '))}</td><td>${esc(when(i.createdAt))}</td><td>${esc(when(i.expiresAt))}</td><td>${i.status}</td><td>${i.status === 'pending' ? `<form class="inline" method="post" action="/invites/${esc(i.id)}/cancel"><button>Cancel</button></form>` : ''}</td></tr>`).join('')
    return c.html(page('Invites', `<p class="muted">Codes are shown once, when created. Create a new code for a person if one was lost.</p><table><tr><th>Person</th><th>Households</th><th>Created</th><th>Expires</th><th>Status</th><th></th></tr>${rows}</table>`))
  })
  app.post('/invites/:id/cancel', async (c) => {
    await cancelInvite(db, c.req.param('id'), await serverNow(db))
    return c.redirect('/invites', 303)
  })

  // Devices
  app.get('/devices', async (c) => {
    const rows = (await listDevices(db)).map((d) => `<tr><td>${esc(d.person)}</td><td>${esc(d.deviceLabel)}</td><td>${d.build}</td><td>${esc(when(d.lastSeenAt))}</td><td><form class="inline" method="post" action="/devices/${esc(d.userId)}/sign-out"><button>Sign out ${esc(d.person)} everywhere</button></form></td></tr>`).join('')
    return c.html(page('Devices', `<table><tr><th>Person</th><th>Device</th><th>Build</th><th>Last seen</th><th></th></tr>${rows}</table>`))
  })
  app.post('/devices/:userId/sign-out', async (c) => {
    await signOutEverywhere(db, c.req.param('userId'), await serverNow(db))
    return c.redirect('/devices', 303)
  })

  // Logs sent by the phones (30 days kept). Everything shown here is escaped: devices write it.
  app.get('/logs', async (c) => {
    const person = c.req.query('person') || undefined
    const buildText = c.req.query('build')
    const build = buildText && Number.isInteger(Number(buildText)) ? Number(buildText) : undefined
    const people = (await listPeople(db)).filter((p) => !p.removedAt)
    const rows = (await listLogs(db, { person, build })).map((l) => `<tr><td>${esc(when(l.createdAt))}</td><td>${esc(l.person ?? '')}</td><td>${esc(l.device ?? '')}</td><td>${esc(l.build ?? '')}</td><td>${esc(l.level)}</td><td>${esc(l.event)}</td><td class="muted">${esc(l.details ?? '')}</td></tr>`).join('')
    const options = people.map((p) => `<option value="${esc(p.id)}"${p.id === person ? ' selected' : ''}>${esc(p.name)}</option>`).join('')
    return c.html(page('Logs', `<form method="get" action="/logs">Person <select name="person"><option value="">Everyone</option>${options}</select>
 Build <input name="build" type="number" min="0" value="${esc(build ?? '')}" style="width:6em"> <button>Filter</button></form>
<table><tr><th>When</th><th>Person</th><th>Device</th><th>Build</th><th>Level</th><th>Event</th><th>Details</th></tr>${rows}</table>`))
  })

  // Minimum version: older apps are asked to update before they receive any more data.
  const versionPage = async (note = '') => page('Minimum version', `${note}<p>Current version: <b>${await getCurrentBuild(db)}</b></p>
<p>Minimum version: <b>${await getMinimumBuild(db)}</b></p>
<p class="muted">Apps older than the minimum still send their waiting changes, then show "Update now" and receive nothing new until updated. It can never be set above the current version. Raise it only for a change older apps cannot understand.</p>
<form method="post" action="/version">Set the minimum to <input name="minimum" type="number" min="0" step="1" value="${await getMinimumBuild(db)}" style="width:6em"> <button>Set</button></form>`)
  app.get('/version', async (c) => c.html(await versionPage()))
  app.post('/version', async (c) => {
    try {
      await setMinimumBuild(db, Number((await c.req.parseBody()).minimum), await getCurrentBuild(db))
    } catch (e) {
      return c.html(await versionPage(`<p class="error">${esc(e instanceof Error ? e.message : 'Something went wrong.')}</p>`), 400)
    }
    return c.redirect('/version', 303)
  })

  // Test clock (development builds only)
  if (__DEV_TOOLS__) {
    app.get('/clock', async (c) => c.html(page('Test clock', `<p>Server time now: <b>${esc(when(await serverNow(db)))}</b></p>
<form method="post" action="/clock">Move the clock forward by <input name="days" type="number" step="0.5" value="0" style="width:5em"> days <button>Set</button></form>
<p class="muted">Use this to test the 7-day auto-clear and expired codes. It exists only in development builds.</p>`)))
    app.post('/clock', async (c) => {
      const days = Number((await c.req.parseBody()).days)
      await setClockOffset(db, Number.isFinite(days) ? Math.round(days * 24 * 60 * 60 * 1000) : 0)
      return c.redirect('/clock', 303)
    })
  }
  return app
}
