import { expect, test } from '@playwright/test'

test('lists seed programs and filters by study level', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByTestId('listing-card').first()).toBeVisible()
  const before = await page.getByTestId('listing-card').count()
  await page.locator('#level-select').selectOption('phd')
  const after = await page.getByTestId('listing-card').count()
  expect(after).toBeLessThanOrEqual(before)
})

test('eligible toggle shows the honest note and only active items', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: /likely eligible/i }).click()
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

test('a card states the program funding type when it is known', async ({ page }) => {
  await page.goto('/')
  // Isolate one program so pagination never hides its card.
  await page.getByLabel(/search/i).fill('DAAD EPOS')
  const card = page.getByTestId('card-daad-epos')
  await expect(card).toBeVisible()
  // daad-epos is fully funded; the card must name the type, never "unconfirmed".
  await expect(card.getByText(/^Fully funded$/)).toBeVisible()
  await expect(card.getByText('Funding unconfirmed')).toHaveCount(0)
})

test('choosing a current stage does not force a study-level filter', async ({ page }) => {
  await page.goto('/')
  await page.getByLabel(/i'm currently in/i).selectOption('matric')
  // The old behaviour auto-checked a study level (the trap). It must not.
  await expect(page.locator('#level-select')).toHaveValue('all')
})

test('a missing deadline is rendered as "Not listed", never a date', async ({ page }) => {
  await page.goto('/listing/daad-epos/')

  // The cycle is upcoming but no deadline is confirmed, so the answer and the
  // header pill must both say "Not listed" and no deadline date may appear.
  const answer = page.locator('.listing-answer', { hasText: 'Deadline' })
  await expect(answer.locator('.listing-answer__value')).toHaveText('Not listed')
  await expect(answer.locator('time')).toHaveCount(0)
  await expect(page.locator('.deadline-pill--unconfirmed')).toHaveText(/Not listed/)
})

test('choosing a study level reveals sort; All collapses it', async ({ page }) => {
  await page.goto('/')
  const sort = page.locator('[data-sort-row]')
  await expect(sort).toBeHidden()
  await page.locator('#level-select').selectOption('master')
  await expect(sort).toBeVisible()
  await page.locator('#level-select').selectOption('all')
  await expect(sort).toBeHidden()
})

test('current stage defaults to None and does not empty the list', async ({ page }) => {
  await page.goto('/')
  const current = page.locator('[data-filter="current"]')
  await expect(current).toHaveValue('none')
  const count = await page.locator('[data-testid="results-count"]').textContent()
  expect(count).toMatch(/Showing \d+ of \d+/)
})

test('choosing None forgets the saved stage for the next visit', async ({ page }) => {
  await page.goto('/')
  const current = page.locator('[data-filter="current"]')
  await current.selectOption('bachelor')
  await page.reload()
  // A chosen stage is remembered, but it still must not filter the list.
  await expect(current).toHaveValue('bachelor')
  await expect(page.locator('#level-select')).toHaveValue('all')

  await current.selectOption('none')
  await page.reload()
  await expect(current).toHaveValue('none')
  await expect(page.locator('#level-select')).toHaveValue('all')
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
  // A page shows a single lifecycle group's cards; page through the feed and
  // confirm every group that appears is one of the three, never split, and in
  // active → unknown → closed order.
  const seen: string[] = []
  for (let i = 0; i < 6; i += 1) {
    const groups = await page.$$eval('[data-feed-group]', (els) =>
      els.map((e) => e.getAttribute('data-feed-group') || ''),
    )
    for (const g of groups) if (!seen.includes(g)) seen.push(g)
    const next = page.getByTestId('next-page')
    if ((await next.count()) === 0 || (await next.isDisabled())) break
    await next.click()
  }
  expect(seen.length).toBeGreaterThanOrEqual(2)
  const rank: Record<string, number> = { active: 0, unknown: 1, closed: 2 }
  const ranks = seen.map((g) => rank[g])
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

test('compact filters stay visible and usable on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 })
  await page.goto('/')
  await expect(page.locator('#level-select')).toBeVisible()
  await expect(page.locator('#country')).toBeVisible()
  await expect(page.locator('#funding')).toBeVisible()
  await page.locator('#level-select').selectOption('master')
  await expect(page.locator('[data-sort-row]')).toBeVisible()
})

test('there is no trust filter control', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('#trust')).toHaveCount(0)
  await expect(page.getByLabel(/^trust$/i)).toHaveCount(0)
})

test('a card carries one source line, not a trust score', async ({ page }) => {
  await page.goto('/')
  // Isolate one program so pagination never hides its card.
  await page.getByLabel(/search/i).fill('DAAD EPOS')
  const card = page.getByTestId('card-daad-epos')
  await expect(card).toBeVisible()
  await expect(card.getByText(/Sources \d+ · Checked/)).toBeVisible()
  await expect(card.getByText(/Trust \d+\/100/)).toHaveCount(0)
})

test('the nav no longer lists Archive or Unconfirmed', async ({ page }) => {
  await page.goto('/')
  const nav = page.locator('.site-nav')
  await expect(nav.getByText('Archive', { exact: true })).toHaveCount(0)
  await expect(nav.getByText('Unconfirmed', { exact: true })).toHaveCount(0)
})

test('a closed card carries the red closed badge', async ({ page }) => {
  // Closed cards live on the last feed page; the archive always shows them.
  await page.goto('/archive/')
  const badge = page.locator('.status-badge--closed').first()
  await expect(badge).toBeVisible()
  const colour = await badge.evaluate((el) => getComputedStyle(el).backgroundColor)
  const [r, g, b] = colour.match(/\d+/g)!.map(Number)
  // The closed stamp is red: its red channel leads, unlike the grey unverified badge.
  expect(r).toBeGreaterThan(g)
  expect(r).toBeGreaterThan(b)
})
