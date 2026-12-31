/// <reference lib="dom" />
import { execSync } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { type APIRequestContext, type BrowserContext, chromium, expect, type Page } from '@playwright/test'

export const ADMIN = 'http://127.0.0.1:8789'
export const APP = 'http://localhost:4173'
export const CODE = /[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{3}/
/** The build number the test app was built with (the commit count, as in vite.config.ts). */
export const APP_BUILD = Number(execSync('git rev-list --count HEAD').toString().trim()) || 0

export const adminPost = (request: APIRequestContext, p: string, form: Record<string, string>) =>
  request.post(`${ADMIN}${p}`, { form, headers: { origin: ADMIN }, maxRedirects: 0 })

export async function newInvite(request: APIRequestContext, name: string, household = 'h-home') {
  const html = await (await adminPost(request, '/people', { name, households: household })).text()
  return html.match(CODE)![0]
}

/** A browser profile on disk: closing and reopening it is like closing and reopening a browser. */
export const profile = (dir: string) => chromium.launchPersistentContext(dir, { baseURL: APP })
export const newProfileDir = () => mkdtempSync(path.join(tmpdir(), 'profile-'))

export async function joinWithCode(ctx: BrowserContext, code: string): Promise<Page> {
  const page = ctx.pages()[0] ?? (await ctx.newPage())
  await page.goto('/')
  await page.getByLabel(/your code/i).fill(code.toLowerCase().replace(/-/g, ' '))
  await page.getByRole('button', { name: /^join/i }).click()
  await page.getByRole('heading', { name: /shopping lists/i }).waitFor()
  // Let the service worker finish installing, so the app can open offline later.
  await page.evaluate(() => navigator.serviceWorker.ready)
  return page
}

/** Creates a person in "Our home", joins a fresh browser profile as them and returns it. */
export async function signedInProfile(request: APIRequestContext, name: string) {
  const dir = newProfileDir()
  const ctx = await profile(dir)
  const page = await joinWithCode(ctx, await newInvite(request, name))
  return { dir, ctx, page }
}

/** Lists is the home screen; Inventory and Settings are in the Menu drawer on it. */
export async function openTab(page: Page, tab: 'Lists' | 'Inventory' | 'Settings') {
  await page.evaluate(() => { location.hash = '#/' })
  await page.getByRole('heading', { name: 'Shopping lists' }).waitFor()
  if (tab === 'Lists') return
  await page.getByRole('button', { name: 'Menu' }).click()
  await page.getByRole('navigation', { name: 'Menu' }).getByRole('button', { name: tab }).click()
}

export async function addPlace(page: Page, name: string) {
  await openTab(page, 'Settings')
  await page.getByLabel('New place name').fill(name)
  await page.getByRole('button', { name: /add place/i }).click()
  await page.getByText(name, { exact: true }).first().waitFor()
}

export async function addItem(page: Page, name: string, placeNames: string | string[]) {
  await openTab(page, 'Inventory')
  await page.getByRole('button', { name: 'Add item', exact: true }).click()
  const sheet = page.getByRole('dialog', { name: /new item/i })
  await sheet.getByLabel('Name').fill(name)
  for (const placeName of [placeNames].flat()) await sheet.getByLabel(placeName, { exact: true }).check()
  await sheet.getByRole('button', { name: /^save$/i }).click()
  await page.getByText(name, { exact: true }).first().waitFor()
}

export async function openPlace(page: Page, placeName: string) {
  await openTab(page, 'Lists')
  await page.getByRole('button', { name: new RegExp(`^${placeName}`) }).click()
  await page.getByRole('heading', { name: placeName, level: 1 }).waitFor()
}

/** Pulls the latest from the server (a person would pull down or tap Refresh). Retries until `check` passes. */
export async function refreshUntil(page: Page, check: () => Promise<void>) {
  await expect(async () => {
    await page.getByRole('button', { name: /refresh/i }).click()
    // Actions have no time limit by default, so a check waiting for something that has not arrived yet would never come back to refresh again.
    page.setDefaultTimeout(3000)
    try { await check() } finally { page.setDefaultTimeout(0) }
  }).toPass({ timeout: 20_000 })
}

/** Creates a brand-new item straight onto a place's list from "I need something". */
export async function createOnList(page: Page, placeName: string, itemName: string, quantity = '') {
  await openPlace(page, placeName)
  await page.getByRole('button', { name: 'Add to list' }).click()
  await page.getByRole('searchbox', { name: 'Search items' }).fill(itemName)
  await page.getByRole('button', { name: new RegExp(`Create "${itemName}"`) }).click()
  await page.getByRole('dialog', { name: /new item/i }).getByRole('button', { name: /^Save and add to .* list$/ }).click()
  await page.getByRole('heading', { name: 'Add to list' }).waitFor()
  const box = page.getByLabel(`Quantity for ${itemName}`)
  await box.waitFor()
  if (quantity) await box.fill(quantity)
  await page.getByRole('button', { name: 'Done' }).click()
  await page.getByRole('heading', { name: placeName, level: 1 }).waitFor()
  await expect(page.locator('.entry', { hasText: itemName })).toBeVisible()
}

export const entry = (page: Page, itemName: string) => page.locator('.entry', { hasText: itemName })
export const tickItem = (page: Page, itemName: string) => entry(page, itemName).locator('.tick').click()
export const shownOrder = async (page: Page) => (await page.locator('.entry .name').allTextContents()).map((t) => t.replace(/ ·.*$/, ''))

/** Waits until every change made on this phone has reached the server (nothing left in the outbox). */
export async function waitUntilSent(page: Page, dbName: string) {
  await page.getByRole('button', { name: /refresh/i }).click()
  await expect.poll(() => page.evaluate((name) => new Promise<number>((resolve, reject) => {
    const open = indexedDB.open(name)
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      const db = open.result
      const req = db.transaction('outbox').objectStore('outbox').count()
      req.onsuccess = () => { db.close(); resolve(req.result) }
      req.onerror = () => reject(req.error)
    }
  }), dbName), { timeout: 15_000 }).toBe(0)
}
