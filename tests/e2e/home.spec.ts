import { expect, test } from '@playwright/test'

test('lists seed programs and filters by study level', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByTestId('listing-card').first()).toBeVisible()
  const before = await page.getByTestId('listing-card').count()
  await page.locator('#level-select').selectOption('phd')
  const after = await page.getByTestId('listing-card').count()
  expect(after).toBeLessThanOrEqual(before)
})

test('search with no matches shows the empty state', async ({ page }) => {
  await page.goto('/')
  await page.getByLabel(/search/i).fill('zzzz-no-match')
  await expect(page.getByTestId('empty-state')).toBeVisible()
})

test('filters by country', async ({ page }) => {
  await page.goto('/')
  await page.locator('#country').selectOption('Germany')
  await expect(page.getByTestId('card-daad-epos')).toBeVisible()
  // Every visible card is the chosen country.
  const countries = await page.$$eval('[data-testid="listing-card"] .lp-card__place', (els) =>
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

test('a missing deadline is rendered as "Not listed", never a date', async ({ page }) => {
  await page.goto('/listing/daad-epos/')

  // The cycle is upcoming but no deadline is confirmed, so the answer must say
  // "Not listed" and no deadline date may appear.
  const answer = page.locator('.detail-answer', { hasText: 'Deadline' })
  await expect(answer.locator('.detail-answer__value')).toHaveText('Not listed')
  await expect(answer.locator('time')).toHaveCount(0)
  await expect(page.locator('.detail-summary__badges .status-badge')).toContainText(/Upcoming/i)
})

test('the sort pill is available before and after choosing a study level', async ({ page }) => {
  await page.goto('/')
  const sort = page.locator('.lp-filter--sort')
  await expect(sort).toBeVisible()
  await page.locator('#level-select').selectOption('master')
  await expect(sort).toBeVisible()
  await page.locator('#level-select').selectOption('all')
  await expect(sort).toBeVisible()
})

test('home groups cards open → upcoming → unverified → closed', async ({ page }) => {
  await page.goto('/')
  const order = await page.$$eval('[data-testid="listing-card"]', (els) =>
    els.map((e) => e.getAttribute('data-group') || ''),
  )
  const rank: Record<string, number> = { open: 0, upcoming: 1, unverified: 2, closed: 3 }
  const ranks = [...new Set(order)].map((group) => rank[group])
  expect(ranks).toEqual([...ranks].sort((a, b) => a - b))
  // The four states are real on the first page, not just possible values.
  expect(new Set(order)).toEqual(new Set(['open', 'upcoming', 'unverified', 'closed']))
})

test('a home card names Open, Upcoming or Closed, never Active', async ({ page }) => {
  await page.goto('/')
  const badges = await page.$$eval('[data-cycle-badge]', (els) =>
    els.map((el) => (el.textContent || '').trim()),
  )
  expect(badges).not.toContain('Active')
  expect(badges).toContain('Open')
  expect(badges).toContain('Upcoming')
  expect(badges).toContain('Closed')
})

test('an upcoming card shows its opening date, not days left', async ({ page }) => {
  await page.goto('/')
  const pill = page.locator('[data-countdown][data-countdown-state="upcoming"]').first()
  await expect(pill).toBeVisible()
  await expect(pill).toContainText(/^Opens \d/)
  await expect(pill).not.toContainText(/days left/)
})

test('home has no hero stats or proof section', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('.hero__stats')).toHaveCount(0)
  await expect(page.locator('.proof')).toHaveCount(0)
})

test('home renders its group headings in order', async ({ page }) => {
  await page.goto('/')
  // The open group starts immediately (the hero carries its count). The later
  // groups keep a visible heading and follow open → upcoming → unverified → closed.
  const groups = await page.$$eval('[data-feed-group]', (els) =>
    els.map((e) => e.getAttribute('data-feed-group') || ''),
  )
  const seen = [...new Set(groups)]
  expect(seen).toEqual(['upcoming', 'unverified', 'closed'])
  const rank: Record<string, number> = { upcoming: 1, unverified: 2, closed: 3 }
  const ranks = seen.map((g) => rank[g])
  expect(ranks).toEqual([...ranks].sort((a, b) => a - b))
})

test('a filtered feed shows no empty group heading', async ({ page }) => {
  await page.goto('/')
  await page.locator('#country').selectOption('Germany')
  const headings = await page.locator('[data-feed-group]').count()
  const cards = await page.getByTestId('listing-card').count()
  expect(headings).toBeGreaterThan(0)
  expect(cards).toBeGreaterThan(0)
})

test('compact filters stay on one row and usable on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 })
  await page.goto('/')
  await expect(page.locator('#level-select')).toBeVisible()
  await expect(page.locator('#country')).toBeVisible()
  await expect(page.locator('#funding')).toBeVisible()
  await expect(page.locator('#status')).toBeVisible()
  await expect(page.locator('#sort')).toBeVisible()
  await expect(page.getByRole('button', { name: /more filters/i })).toHaveCount(0)

  // Five compact pills share one row and stretch the full search width.
  const boxes = await page.locator('.lp-filter').evaluateAll((els) =>
    els.map((el) => {
      const rect = el.getBoundingClientRect()
      return {
        top: Math.round(rect.top),
        width: Math.round(rect.width),
        right: Math.round(rect.right),
        height: Math.round(rect.height),
      }
    }),
  )
  expect(boxes).toHaveLength(5)
  expect(new Set(boxes.map((box) => box.top)).size).toBe(1)
  expect(Math.max(...boxes.map((box) => box.right))).toBeLessThanOrEqual(360)
  expect(boxes.every((box) => box.height >= 44)).toBe(true)
  // Content-width pills, not five full-width quarters with squeezed text.
  expect(Math.max(...boxes.map((box) => box.width))).toBeLessThan(130)

  const row = await page.evaluate(() => {
    const row = document.querySelector<HTMLElement>('.lp-filters__row')!.getBoundingClientRect()
    const wrap = document.querySelector<HTMLElement>('.lp-filters')!.getBoundingClientRect()
    return { row: row.width, wrap: wrap.width, right: row.right }
  })
  expect(Math.abs(row.row - row.wrap)).toBeLessThanOrEqual(1)
  expect(Math.abs(Math.max(...boxes.map((box) => box.right)) - row.right)).toBeLessThanOrEqual(1)

  await page.locator('#level-select').selectOption('master')
  await expect(page.locator('#level-select')).toHaveValue('master')

  // A long selected value must not force truncation or a second row.
  await page.locator('#status').selectOption('unverified')
  const fit = await page.evaluate(() => {
    const labels = [...document.querySelectorAll<HTMLElement>('.lp-filter [data-select-label]')]
    const tops = new Set(
      [...document.querySelectorAll<HTMLElement>('.lp-filter')].map((el) =>
        Math.round(el.getBoundingClientRect().top),
      ),
    )
    return {
      noClip: labels.every((label) => label.scrollWidth <= label.clientWidth),
      oneRow: tops.size === 1,
    }
  })
  expect(fit).toEqual({ noClip: true, oneRow: true })
})

test('filter pill opens a compact scrollable menu', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 })
  await page.goto('/')
  const pill = page.locator('.lp-filter--country')
  await pill.click()
  await expect(pill).toHaveAttribute('aria-expanded', 'true')
  const menu = page.locator('.lp-filter__menu:not([hidden])')
  await expect(menu).toBeVisible()

  const metrics = await menu.evaluate((el) => ({
    height: el.getBoundingClientRect().height,
    scrollHeight: el.scrollHeight,
    clientHeight: el.clientHeight,
  }))
  expect(metrics.height).toBeLessThanOrEqual(261)
  expect(metrics.scrollHeight).toBeGreaterThan(metrics.clientHeight)

  await menu.getByRole('option', { name: 'Canada' }).click()
  await expect(page.locator('#country')).toHaveValue('Canada')
  await expect(menu).toBeHidden()
  await expect(pill).toHaveAttribute('aria-expanded', 'false')
})

test('sort pill changes the feed order and the URL', async ({ page }) => {
  await page.goto('/')
  await page.locator('#sort').selectOption('name')
  await expect(page.locator('#sort')).toHaveValue('name')
  await expect(page.locator('.lp-filter--sort [data-select-label]')).toHaveText(/name/i)
  await expect.poll(() => page.evaluate(() => new URL(location.href).searchParams.get('sort'))).toBe('name')
})

test('the status pill narrows by cycle state and verification', async ({ page }) => {
  await page.goto('/')
  const total = async () => Number(await page.locator('[data-stat="total"]').textContent())
  const before = await total()

  await page.locator('#status').selectOption('upcoming')
  await expect(page.locator('#status')).toHaveValue('upcoming')
  expect(await total()).toBeLessThan(before)
  const upcomingBadges = await page.locator('[data-cycle-badge]').allTextContents()
  expect(upcomingBadges.every((label) => label.trim() === 'Upcoming')).toBe(true)

  await page.locator('#status').selectOption('verified')
  await expect(page.locator('#status')).toHaveValue('verified')
  expect(await total()).toBeLessThan(before)
  await expect(page.locator('[data-feed-group="unverified"]')).toHaveCount(0)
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
