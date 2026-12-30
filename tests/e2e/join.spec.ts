/// <reference lib="dom" />
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { type APIRequestContext, type BrowserContext, chromium, expect, test } from '@playwright/test'

const ADMIN = 'http://127.0.0.1:8789'
const APP = 'http://localhost:4173'
const CODE = /[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{3}/

const adminPost = (request: APIRequestContext, p: string, form: Record<string, string>) =>
  request.post(`${ADMIN}${p}`, { form, headers: { origin: ADMIN }, maxRedirects: 0 })

async function newInvite(request: APIRequestContext, name: string, household = 'h-home') {
  const html = await (await adminPost(request, '/people', { name, households: household })).text()
  return html.match(CODE)![0]
}
const inviteStatus = async (request: APIRequestContext, person: string) => {
  const html = await (await request.get(`${ADMIN}/invites`)).text()
  return html.match(new RegExp(`<td>${person}</td>.*?<td>(pending|used|expired|cancelled)</td>`))![1]
}

/** A browser profile on disk: closing and reopening it is like closing and reopening a browser. */
const profile = (dir: string) => chromium.launchPersistentContext(dir, { baseURL: APP })

async function typeCodeAndJoin(ctx: BrowserContext, code: string) {
  const page = ctx.pages()[0] ?? (await ctx.newPage())
  await page.goto('/')
  await page.getByLabel(/your code/i).fill(code.toLowerCase().replace(/-/g, ' '))
  await page.getByRole('button', { name: /^join/i }).click()
  return page
}

test.afterEach(async ({ request }) => { await adminPost(request, '/clock', { days: '0' }) })

test('an invited person joins from a second browser profile and stays logged in', async ({ request }) => {
  const code = await newInvite(request, 'Robin')
  const dir = mkdtempSync(path.join(tmpdir(), 'profile-'))

  // Opening the QR link shows the code but does not use it up.
  let ctx = await profile(dir)
  const landing = await ctx.newPage()
  await landing.goto(`/join#${code}`)
  await expect(landing.getByText(code)).toBeVisible()
  await expect(landing.getByRole('heading', { name: /add the app to your home screen/i })).toBeVisible()
  expect(await inviteStatus(request, 'Robin')).toBe('pending')

  // Typing the code into the app (lower case, spaces) logs them in.
  const page = await typeCodeAndJoin(ctx, code)
  await expect(page.getByRole('heading', { name: /shopping lists/i })).toBeVisible()
  expect(await inviteStatus(request, 'Robin')).toBe('used')

  // Close the whole browser profile and open it again: still logged in.
  await ctx.close()
  ctx = await profile(dir)
  const again = await ctx.newPage()
  await again.goto('/')
  await expect(again.getByRole('heading', { name: /shopping lists/i })).toBeVisible()
  await expect(again.getByLabel(/your code/i)).toHaveCount(0)
  await ctx.close()
})

test('used, expired and cancelled codes fail with a clear message', async ({ request, browser }) => {
  const used = await newInvite(request, 'Used Person')
  const first = await browser.newContext({ baseURL: APP })
  await typeCodeAndJoin(first, used)
  await expect((await first.pages()[0]).getByRole('heading', { name: /shopping lists/i })).toBeVisible()

  const other = await browser.newContext({ baseURL: APP })
  const p1 = await typeCodeAndJoin(other, used)
  await expect(p1.getByText(/already used/i)).toBeVisible()

  const soon = await newInvite(request, 'Late Person')
  await adminPost(request, '/clock', { days: '8' })
  const p2 = await typeCodeAndJoin(await browser.newContext({ baseURL: APP }), soon)
  await expect(p2.getByText(/expired/i)).toBeVisible()
  await adminPost(request, '/clock', { days: '0' })

  const cancelled = await newInvite(request, 'Cancelled Person')
  const list = await (await request.get(`${ADMIN}/invites`)).text()
  const id = list.match(new RegExp(`/invites/([^/]+)/cancel`))![1]
  await adminPost(request, `/invites/${id}/cancel`, {})
  const p3 = await typeCodeAndJoin(await browser.newContext({ baseURL: APP }), cancelled)
  await expect(p3.getByText(/cancelled/i)).toBeVisible()
  await first.close(); await other.close()
})
