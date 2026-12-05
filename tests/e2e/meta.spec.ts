import { expect, test } from '@playwright/test'

test('home has title, description, and OG tags', async ({ page }) => {
  await page.goto('/')
  await expect(page).toHaveTitle(/scholarship/i)
  await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', /scholarship/i)
  await expect(page.locator('meta[property="og:title"]')).toHaveCount(1)
})

test('about page carries the sourcing disclaimer', async ({ page }) => {
  await page.goto('/about/')
  await expect(page.getByText(/official sources used/i)).toBeVisible()
})

test('unknown page shows a useful 404', async ({ page }) => {
  const response = await page.goto('/does-not-exist/')
  expect(response?.status()).toBe(404)
  await expect(page.getByRole('heading', { name: /not found/i })).toBeVisible()
  await expect(page.getByRole('link', { name: /browse scholarships/i })).toBeVisible()
})

test('sitemap and robots are published', async ({ request }) => {
  const sitemap = await request.get('/sitemap-index.xml')
  expect(sitemap.status()).toBe(200)
  expect(await sitemap.text()).toContain('<sitemapindex')

  const robots = await request.get('/robots.txt')
  expect(robots.status()).toBe(200)
  expect(await robots.text()).toContain('Sitemap:')
})

test('the unconfirmed shelf is noindex and never enters the sitemap', async ({ request }) => {
  const page = await request.get('/leads/')
  expect(page.status()).toBe(200)
  const html = await page.text()

  // A lead is a pointer. It must never carry a deadline or an Apply button,
  // and it must stay out of search indexes.
  expect(html).toMatch(/<meta[^>]+name="robots"[^>]+content="noindex"/)
  expect(html).not.toMatch(/<time[\s>]/)
  expect(html).not.toMatch(/datetime=/)
  expect(html).not.toMatch(/<a[^>]*>\s*Apply\s*<\/a>/i)

  const index = await request.get('/sitemap-index.xml')
  const indexText = await index.text()
  const locations = [...indexText.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]!)
  expect(locations.length).toBeGreaterThan(0)

  for (const location of locations) {
    const child = await request.get(new URL(location).pathname)
    expect(child.status()).toBe(200)
    expect(await child.text()).not.toContain('/leads')
  }
})

test('the site is installable', async ({ page, request }) => {
  await page.goto('/')
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute(
    'href',
    '/manifest.webmanifest',
  )

  const manifest = await request.get('/manifest.webmanifest')
  expect(manifest.status()).toBe(200)
  const body = await manifest.json()
  expect(body.display).toBe('standalone')
  expect(body.start_url).toBe('/')
  expect(body.icons.map((icon: { sizes: string }) => icon.sizes)).toEqual(
    expect.arrayContaining(['192x192', '512x512']),
  )
  expect(body.icons.some((icon: { purpose?: string }) => icon.purpose === 'maskable')).toBe(true)
})

test('manifest icons resolve', async ({ request }) => {
  for (const path of [
    '/brand/icon-192.png',
    '/brand/icon-512.png',
    '/brand/icon-maskable-512.png',
  ]) {
    const response = await request.get(path)
    expect(response.status(), path).toBe(200)
    expect(response.headers()['content-type'], path).toContain('image/png')
  }
})
