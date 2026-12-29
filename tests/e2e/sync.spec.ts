/// <reference lib="dom" />
import { expect, test } from '@playwright/test'
import { addItem, addPlace, adminPost, APP, newInvite, openTab, profile, signedInProfile } from './helpers'

test('changes made offline survive closing the browser and reach another phone after reconnecting, once', async ({ request }) => {
  const a = await signedInProfile(request, 'Offline Olive')
  const b = await signedInProfile(request, 'Online Omar')

  // Olive loses her connection and adds a place and an item; both wait to be sent.
  await a.ctx.setOffline(true)
  await addPlace(a.page, 'Costco')
  await addItem(a.page, 'Tea bags', 'Costco')
  await expect(a.page.getByText(/Offline, 3 changes waiting/)).toBeVisible()

  // She closes the whole browser and opens it again, still offline: the app opens and nothing is lost.
  await a.ctx.close()
  const ctx = await profile(a.dir)
  await ctx.setOffline(true)
  const page = await ctx.newPage()
  await page.goto('/')
  await expect(page.getByRole('heading', { name: /shopping lists/i })).toBeVisible()
  await expect(page.getByText(/Offline, 3 changes waiting/)).toBeVisible()
  await openTab(page, 'Inventory')
  await expect(page.getByText('Tea bags', { exact: true })).toBeVisible()

  // Back online: her phone sends everything.
  await ctx.setOffline(false)
  await expect(page.getByText(/^Synced$/)).toBeVisible({ timeout: 15_000 })

  // Omar's phone shows both within moments of refreshing, with no duplicates.
  await b.page.getByRole('button', { name: /refresh/i }).click()
  await openTab(b.page, 'Lists')
  const card = b.page.locator('.card', { hasText: 'Costco' })
  await expect(card).toHaveCount(1, { timeout: 15_000 })
  await expect(card).toContainText('1 item can be bought here')
  await openTab(b.page, 'Settings')
  await expect(b.page.getByText('Costco', { exact: true })).toHaveCount(1)
  await openTab(b.page, 'Inventory')
  await expect(b.page.getByText('Tea bags', { exact: true })).toHaveCount(1)

  await ctx.close(); await b.ctx.close()
})

test('a place added in the app needs no code change and shows in the Lists tab of the other phone', async ({ request }) => {
  const a = await signedInProfile(request, 'Place Pia')
  const b = await signedInProfile(request, 'Place Pete')
  await addPlace(a.page, 'Bulk Barn')
  await openTab(b.page, 'Lists')
  // Pulling to refresh until it arrives: the other phone has to send it first.
  await expect(async () => {
    await b.page.getByRole('button', { name: /refresh/i }).click()
    await expect(b.page.getByText('Bulk Barn', { exact: true })).toBeVisible({ timeout: 1500 })
  }).toPass({ timeout: 15_000 })
  await a.ctx.close(); await b.ctx.close()
})

test('sending the same request twice changes nothing the second time', async ({ playwright, request }) => {
  const code = await newInvite(request, 'Api Ada')
  const api = await playwright.request.newContext({ baseURL: APP, extraHTTPHeaders: { origin: APP } })
  const joined = await api.post('/api/join', { data: { code, deviceLabel: 'api test' } })
  expect(joined.ok()).toBe(true)
  const first = await (await api.post('/api/sync', { data: { householdId: 'h-home', since: 0, syncVersion: '', ops: [], build: 9999 } })).json()

  const body = {
    householdId: 'h-home', since: first.rev, syncVersion: first.syncVersion, build: 9999,
    ops: [{ id: 'e2e-op-1', v: 1, table: 'places', rowId: 'e2e-place', kind: 'upsert', fields: { name: 'Twice place' }, ts: Date.now() }],
  }
  const a = await (await api.post('/api/sync', { data: body })).json()
  const b = await (await api.post('/api/sync', { data: { ...body, since: a.rev } })).json()
  expect(a.applied).toEqual(['e2e-op-1'])
  expect(b.applied).toEqual(['e2e-op-1'])
  expect(b.rev).toBe(a.rev)
  expect(b.rows).toEqual({})
  const all = await (await api.post('/api/sync', { data: { ...body, since: 0, syncVersion: '', ops: [] } })).json()
  expect(all.rows.places.filter((p: { id: string }) => p.id === 'e2e-place')).toHaveLength(1)
  await api.dispose()
  await adminPost(request, '/version', { minimum: '0' })
})
