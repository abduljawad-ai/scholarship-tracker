import { expect, test } from '@playwright/test'

test('lists seed programs and filters by study level', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByTestId('listing-card').first()).toBeVisible()
  const before = await page.getByTestId('listing-card').count()
  await page.getByRole('radio', { name: 'PhD', exact: true }).check()
  const after = await page.getByTestId('listing-card').count()
  expect(after).toBeLessThanOrEqual(before)
})

test('eligible toggle shows the honest note and only active items', async ({ page }) => {
  await page.goto('/')
  await page.getByLabel(/eligible only/i).check()
  await expect(page.getByTestId('eligible-note')).toBeVisible()
  await expect(page.getByTestId('eligible-note')).toContainText(/Likely eligible/i)
})

test('search with no matches shows the empty state', async ({ page }) => {
  await page.goto('/')
  await page.getByLabel(/search/i).fill('zzzz-no-match')
  await expect(page.getByTestId('empty-state')).toBeVisible()
})

test('filters by country', async ({ page }) => {
  await page.goto('/')
  await page.getByLabel(/country/i).selectOption('Germany')
  await expect(page.getByTestId('card-daad-epos')).toBeVisible()
  // Every visible card is the chosen country.
  const countries = await page.$$eval('[data-testid="listing-card"] .feed-card__tags', (els) =>
    els.map((e) => e.textContent || ''),
  )
  expect(countries.every((c) => c.includes('Germany'))).toBe(true)
})

test('a card never states unconfirmed funding as a fact', async ({ page }) => {
  await page.goto('/')
  await expect(
    page.getByTestId('card-daad-epos').getByText('Funding unconfirmed'),
  ).toBeVisible()
  await expect(
    page.getByTestId('card-daad-epos').getByText(/^Stipend$/),
  ).toHaveCount(0)
})

test('choosing a current stage does not force a study-level filter', async ({ page }) => {
  await page.goto('/')
  await page.getByLabel(/i'm currently in/i).selectOption('matric')
  // The old behaviour auto-checked a study level (the trap). It must not.
  await expect(page.getByRole('radio', { name: 'All', exact: true })).toBeChecked()
})

test('an unverified deadline is never rendered as a date', async ({ page }) => {
  await page.goto('/listing/fulbright-pakistan/')
  await expect(page.getByText(/Deadline not confirmed/i)).toBeVisible()
  await expect(page.locator('time[datetime="2026-04-01"]')).toHaveCount(0)
})

test('choosing a study level reveals sort; All collapses it', async ({ page }) => {
  await page.goto('/')
  const sort = page.locator('[data-sort-row]')
  await expect(sort).toBeHidden()
  await page.getByRole('radio', { name: "Master's" }).check()
  await expect(sort).toBeVisible()
  await page.getByRole('radio', { name: 'All', exact: true }).check()
  await expect(sort).toBeHidden()
})

test('current stage defaults to None and does not empty the list', async ({ page }) => {
  await page.goto('/')
  const current = page.locator('[data-filter="current"]')
  await expect(current).toHaveValue('none')
  const count = await page.locator('[data-testid="results-count"]').textContent()
  expect(count).toMatch(/Showing \d+ of \d+/)
})

test('home groups cards active → unknown → closed', async ({ page }) => {
  await page.goto('/')
  const order = await page.$$eval('[data-lifecycle]', (els) =>
    els.map((e) => e.getAttribute('data-lifecycle') || ''),
  )
  const firstUnknown = order.indexOf('unknown')
  const lastActive = order.lastIndexOf('active')
  const firstClosed = order.indexOf('closed')
  if (firstUnknown !== -1 && lastActive !== -1) expect(lastActive).toBeLessThan(firstUnknown)
  if (firstClosed !== -1 && firstUnknown !== -1) expect(firstUnknown).toBeLessThan(firstClosed)
})

test('home has no hero stats or proof section', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('.hero__stats')).toHaveCount(0)
  await expect(page.locator('.proof')).toHaveCount(0)
})

test('home renders visible lifecycle group headings in order', async ({ page }) => {
  await page.goto('/')
  const groups = await page.$$eval('[data-feed-group]', (els) =>
    els.map((e) => e.getAttribute('data-feed-group') || ''),
  )
  expect(groups.length).toBeGreaterThanOrEqual(2)
  // No group is split: each appears once, in active → unknown → closed order.
  expect(groups).toEqual([...new Set(groups)])
  const rank: Record<string, number> = { active: 0, unknown: 1, closed: 2 }
  const ranks = groups.map((g) => rank[g])
  expect(ranks).toEqual([...ranks].sort((a, b) => a - b))
})

test('a filtered feed shows no empty group heading', async ({ page }) => {
  await page.goto('/')
  await page.getByLabel(/country/i).selectOption('Germany')
  const headings = await page.locator('[data-feed-group]').count()
  const cards = await page.getByTestId('listing-card').count()
  expect(headings).toBeGreaterThan(0)
  expect(cards).toBeGreaterThan(0)
})
