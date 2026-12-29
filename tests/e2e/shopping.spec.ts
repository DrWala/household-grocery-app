/// <reference lib="dom" />
import { expect, test } from '@playwright/test'
import { addItem, addPlace, adminPost, createOnList, entry, openPlace, openTab, profile, refreshUntil, shownOrder, signedInProfile, tickItem } from './helpers'

test.afterEach(async ({ request }) => { await adminPost(request, '/clock', { days: '0' }) })

test('an item tagged for two places appears only on the list it was added to, on both phones', async ({ request }) => {
  const a = await signedInProfile(request, 'Tag Tina')
  const b = await signedInProfile(request, 'Tag Tom')
  await addPlace(a.page, 'Alpha NTUC'); await addPlace(a.page, 'Alpha Malaysia')
  await addItem(a.page, 'Milk powder', ['Alpha NTUC', 'Alpha Malaysia'])

  await openPlace(a.page, 'Alpha Malaysia')
  await a.page.getByRole('button', { name: 'I need something' }).click()
  await a.page.getByRole('searchbox', { name: 'Search items' }).fill('mlik')
  await a.page.getByRole('button', { name: 'All items' }).click()
  await a.page.getByRole('button', { name: /Milk powder/ }).click()
  await a.page.getByLabel('Quantity for Milk powder').fill('2 tins')
  await a.page.getByRole('button', { name: 'Done' }).click()
  await expect(entry(a.page, 'Milk powder')).toContainText('2 tins')

  await openPlace(a.page, 'Alpha NTUC')
  await expect(a.page.getByText(/nothing on this list yet/i)).toBeVisible()

  await refreshUntil(b.page, async () => { await openPlace(b.page, 'Alpha Malaysia'); await expect(entry(b.page, 'Milk powder')).toBeVisible({ timeout: 1500 }) })
  await openPlace(b.page, 'Alpha NTUC')
  await expect(b.page.getByText(/nothing on this list yet/i)).toBeVisible()
  await a.ctx.close(); await b.ctx.close()
})

test('with 10 items on NTUC and 8 ticked, finishing leaves exactly the 2 unbought on both phones', async ({ request }) => {
  const a = await signedInProfile(request, 'Finish Fay')
  const b = await signedInProfile(request, 'Finish Finn')
  await addPlace(a.page, 'Beta NTUC')
  const names = ['Thing A', 'Thing B', 'Thing C', 'Thing D', 'Thing E', 'Thing F', 'Thing G', 'Thing H', 'Thing I', 'Thing J']
  for (const n of names) await createOnList(a.page, 'Beta NTUC', n)
  for (const n of names.slice(0, 8)) await tickItem(a.page, n)
  await expect(a.page.getByText('8 of 10 done')).toBeVisible()

  await a.page.getByRole('button', { name: 'Finish shopping' }).click()
  await a.page.getByRole('button', { name: 'Clear 8 bought items' }).click()
  await expect(a.page.getByRole('heading', { name: 'Beta NTUC', level: 1 })).toBeVisible()
  await openPlace(a.page, 'Beta NTUC')
  await expect(a.page.locator('.entry')).toHaveCount(2)
  expect((await shownOrder(a.page)).sort()).toEqual(['Thing I', 'Thing J'])

  await refreshUntil(b.page, async () => { await openPlace(b.page, 'Beta NTUC'); await expect(b.page.locator('.entry')).toHaveCount(2, { timeout: 1500 }) })
  expect((await shownOrder(b.page)).sort()).toEqual(['Thing I', 'Thing J'])
  await expect(b.page.getByText('0 of 2 done')).toBeVisible()
  await a.ctx.close(); await b.ctx.close()
})

test('a whole shopping trip works offline, survives closing the browser, and arrives once on the other phone', async ({ request }) => {
  const a = await signedInProfile(request, 'Trip Tara')
  const b = await signedInProfile(request, 'Trip Tim')
  await a.ctx.setOffline(true)

  await addPlace(a.page, 'Offline Mart')
  await createOnList(a.page, 'Offline Mart', 'Oat milk', '2')
  await createOnList(a.page, 'Offline Mart', 'Rice bag', '5 kg')
  await addItem(a.page, 'Soap', 'Offline Mart')

  // Browse what can be bought here: tap Soap onto the list.
  await openPlace(a.page, 'Offline Mart')
  await a.page.getByRole('button', { name: 'I need something' }).click()
  await a.page.getByRole('button', { name: /^Soap/ }).click()
  await expect(a.page.getByLabel('Quantity for Soap')).toBeVisible()
  await a.page.getByRole('button', { name: 'Done' }).click()

  // Shop: tick all three, and say 1 more rice bag is still needed.
  await tickItem(a.page, 'Oat milk'); await tickItem(a.page, 'Soap'); await tickItem(a.page, 'Rice bag')
  await a.page.getByRole('button', { name: 'Details for Rice bag' }).click()
  await a.page.getByLabel('Quantity still needed').fill('1 more')
  await a.page.getByRole('button', { name: 'Still need more' }).click()
  await expect(entry(a.page, 'Rice bag').filter({ hasText: '1 more' })).toBeVisible()

  // Close the browser and open it again, still offline.
  await a.ctx.close()
  const ctx = await profile(a.dir)
  await ctx.setOffline(true)
  const page = await ctx.newPage()
  await page.goto('/')
  await expect(page.getByRole('heading', { name: /shopping lists/i })).toBeVisible()
  await openPlace(page, 'Offline Mart')
  await expect(page.getByText('3 of 4 done')).toBeVisible()

  // Finish, then put the soap back.
  await page.getByRole('button', { name: 'Finish shopping' }).click()
  await page.getByRole('button', { name: 'Clear 3 bought items' }).click()
  await openTab(page, 'Lists')
  await page.getByRole('button', { name: 'Recently bought' }).click()
  await expect(page.getByRole('heading', { name: /^Soap/ })).toBeVisible()
  await page.locator('.card', { hasText: 'Soap' }).getByRole('button', { name: 'Put back on list' }).click()
  await openPlace(page, 'Offline Mart')
  await expect(entry(page, 'Soap')).toBeVisible()

  // Back online: everything is sent; the other phone sees the same, with no duplicates.
  await ctx.setOffline(false)
  await expect(page.getByText(/^Synced$/)).toBeVisible({ timeout: 20_000 })
  await refreshUntil(b.page, async () => { await openPlace(b.page, 'Offline Mart'); await expect(b.page.locator('.entry')).toHaveCount(2, { timeout: 1500 }) })
  expect((await shownOrder(b.page)).sort()).toEqual(['Rice bag', 'Soap'])
  await expect(entry(b.page, 'Rice bag')).toContainText('1 more')
  await openTab(b.page, 'Lists')
  await b.page.getByRole('button', { name: 'Recently bought' }).click()
  // The household's history also holds other tests' items, so look at ours: each was bought once, nothing doubled.
  for (const name of ['Oat milk', 'Rice bag', 'Soap']) await expect(b.page.locator('.recent-name', { hasText: name })).toHaveCount(1)
  await ctx.close(); await b.ctx.close()
})

test('an item moved in the list returns to its place when it is added again, on both phones', async ({ request }) => {
  const a = await signedInProfile(request, 'Order Olga')
  const b = await signedInProfile(request, 'Order Otto')
  await addPlace(a.page, 'Gamma NTUC')
  for (const n of ['Apples', 'Bread', 'Cheese']) await createOnList(a.page, 'Gamma NTUC', n)
  expect(await shownOrder(a.page)).toEqual(['Apples', 'Bread', 'Cheese'])

  await a.page.getByRole('button', { name: 'Details for Apples' }).click()
  await a.page.getByRole('button', { name: 'Move down' }).click()
  await a.page.getByRole('button', { name: 'Close' }).click()
  await expect.poll(() => shownOrder(a.page)).toEqual(['Bread', 'Apples', 'Cheese'])
  await a.page.reload()
  await expect.poll(() => shownOrder(a.page)).toEqual(['Bread', 'Apples', 'Cheese'])

  await a.page.getByRole('button', { name: 'Details for Apples' }).click()
  await a.page.getByRole('button', { name: /remove from list/i }).click()
  await expect(entry(a.page, 'Apples')).toHaveCount(0)
  await a.page.getByRole('button', { name: 'I need something' }).click()
  await a.page.getByRole('searchbox', { name: 'Search items' }).fill('apples')
  await a.page.getByRole('button', { name: /Apples/ }).click()
  await a.page.getByLabel('Quantity for Apples').waitFor()
  await a.page.getByRole('button', { name: 'Done' }).click()
  await expect.poll(() => shownOrder(a.page)).toEqual(['Bread', 'Apples', 'Cheese'])

  await refreshUntil(b.page, async () => { await openPlace(b.page, 'Gamma NTUC'); expect(await shownOrder(b.page)).toEqual(['Bread', 'Apples', 'Cheese']) })
  await a.ctx.close(); await b.ctx.close()
})

test('something ticked and never finished is cleared by itself after 7 days and shows under Recently bought', async ({ request }) => {
  const a = await signedInProfile(request, 'Clear Cleo')
  await addPlace(a.page, 'Delta NTUC')
  await createOnList(a.page, 'Delta NTUC', 'Forgotten tea')
  await tickItem(a.page, 'Forgotten tea')
  await expect(a.page.getByText('1 of 1 done')).toBeVisible()
  await expect(a.page.getByText(/^Synced$/)).toBeVisible({ timeout: 15_000 })

  await adminPost(request, '/clock', { days: '8' })
  await refreshUntil(a.page, async () => { await expect(a.page.getByText(/nothing on this list yet/i)).toBeVisible({ timeout: 1500 }) })
  await openTab(a.page, 'Lists')
  await a.page.getByRole('button', { name: 'Recently bought' }).click()
  await expect(a.page.locator('.card', { hasText: 'Forgotten tea' })).toContainText('cleared automatically')
  await a.ctx.close()
})
