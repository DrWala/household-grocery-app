/// <reference lib="dom" />
import { expect, test } from '@playwright/test'

test('serves an installable manifest with real icons', async ({ request }) => {
  const res = await request.get('/manifest.webmanifest')
  expect(res.status()).toBe(200)
  const m = await res.json()
  expect(m.name).toBeTruthy()
  expect(m.display).toBe('standalone')
  expect(m.start_url).toBe('/')
  const sizes = m.icons.map((i: { sizes: string }) => i.sizes)
  expect(sizes).toEqual(expect.arrayContaining(['192x192', '512x512']))
  expect(m.icons.some((i: { purpose?: string }) => i.purpose?.includes('maskable'))).toBe(true)
  for (const icon of m.icons) {
    const r = await request.get(icon.src)
    expect(r.status(), icon.src).toBe(200)
    expect(r.headers()['content-type']).toContain('image/png')
  }
})

test('never lets the browser cache the page shell or the service worker', async ({ request }) => {
  for (const path of ['/', '/sw.js', '/join']) {
    const r = await request.get(path)
    expect(r.status(), path).toBe(200)
    expect(r.headers()['cache-control'], path).toMatch(/no-cache|no-store|max-age=0/)
  }
  expect((await request.get('/sw.js')).headers()['content-type']).toMatch(/javascript/)
})

test('registers a service worker and is marked noindex', async ({ page }) => {
  await page.goto('/join#K7QM-X2PA-R9T')
  await page.evaluate(() => navigator.serviceWorker.ready)
  expect((await page.evaluate(() => navigator.serviceWorker.getRegistration()).then((r) => !!r))).toBe(true)
  expect(await page.locator('meta[name=robots]').getAttribute('content')).toBe('noindex')
  expect(await page.locator('link[rel=apple-touch-icon]').getAttribute('href')).toBeTruthy()
  await expect(page.getByText('K7QM-X2PA-R9T')).toBeVisible()
})
