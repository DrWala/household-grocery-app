/// <reference lib="dom" />
import { expect, test } from '@playwright/test'
import { addPlace, adminPost, ADMIN, APP, APP_BUILD, newInvite, openTab, signedInProfile } from './helpers'

test.afterEach(async ({ request }) => { await adminPost(request, '/version', { minimum: '0' }) })

test('a forced update keeps waiting changes, asks once, never loops, and lifts when the minimum is lowered', async ({ request, playwright }) => {
  const a = await signedInProfile(request, 'Update Una')
  const code = await newInvite(request, 'Update Uri')
  const other = await playwright.request.newContext({ baseURL: APP, extraHTTPHeaders: { origin: APP } })
  await other.post('/api/join', { data: { code, deviceLabel: 'other phone' } })

  // Una makes a change offline; meanwhile the owner raises the minimum above this app's build.
  await a.ctx.setOffline(true)
  await addPlace(a.page, 'Made before the update')
  await expect(a.page.getByText(/Offline, 1 change waiting/)).toBeVisible()
  const raised = await adminPost(request, '/version', { minimum: String(APP_BUILD + 1) })
  expect(raised.status()).toBe(303)

  // Reconnecting sends her change first, then asks her to update.
  let loads = 0
  a.page.on('load', () => { loads++ })
  await a.ctx.setOffline(false)
  await expect(a.page.getByRole('button', { name: /update now/i })).toBeVisible({ timeout: 15_000 })

  // A newer app (build above the minimum) already has her change.
  const seen = await (await other.post('/api/sync', { data: { householdId: 'h-home', since: 0, syncVersion: '', ops: [], build: APP_BUILD + 5 } })).json()
  expect(seen.rows.places.map((p: { name: string }) => p.name)).toContain('Made before the update')

  // One reload is tried; when it does not help she is told to close and reopen, and the page stays put.
  await a.page.getByRole('button', { name: /update now/i }).click()
  await expect(a.page.getByRole('heading', { name: /close and reopen the app/i })).toBeVisible({ timeout: 15_000 })
  const afterFirst = loads
  await a.page.waitForTimeout(3000)
  expect(loads).toBe(afterFirst)
  await expect(a.page.getByRole('heading', { name: /close and reopen the app/i })).toBeVisible()

  // Lowering the minimum restores the app.
  await adminPost(request, '/version', { minimum: '0' })
  await a.page.getByRole('button', { name: /retry/i }).click()
  await expect(a.page.getByRole('heading', { name: /household settings/i })).toBeVisible({ timeout: 15_000 }) // back where she was
  await expect(a.page.getByText(/Synced/)).toBeVisible()
  await other.dispose(); await a.ctx.close()
})

test('an uncaught error in the page reaches the admin logs with the right person and build', async ({ request }) => {
  const a = await signedInProfile(request, 'Logs Lena')
  await a.page.evaluate(() => { setTimeout(() => { throw new TypeError('e2e boom') }, 0) })
  await a.page.waitForTimeout(300)
  await a.page.goto('/#/diagnostics')
  await a.page.getByRole('button', { name: /send report/i }).click()
  await expect(a.page.getByText(/report sent/i)).toBeVisible()
  await openTab(a.page, 'Lists')

  const html = await (await request.get(`${ADMIN}/logs?build=${APP_BUILD}`)).text()
  const row = html.split('</tr>').find((r) => r.includes('client.error') && r.includes('Logs Lena'))
  expect(row, 'a client.error row for Lena').toBeTruthy()
  expect(row).toContain(`<td>${APP_BUILD}</td>`)
  expect(row).toContain('TypeError')
  expect(html).not.toContain('e2e boom') // messages are kept out unless the app chose to send them
  await a.ctx.close()
})
