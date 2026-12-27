import { expect, test, type Page } from '@playwright/test'

// The panel stages a draft, so a test must open it, tick boxes, then Apply.
async function openPanel(page: Page): Promise<void> {
  await page.locator('[data-filter-open]').click()
  await expect(page.locator('[data-filter-panel]')).toBeVisible()
}

async function apply(page: Page): Promise<void> {
  await closeDrops(page)
  await page.locator('[data-filter-apply]').click()
  await expect(page.locator('[data-filter-panel]')).toBeHidden()
}

// Every facet is a click-to-reveal dropdown; Sort is single-select.
async function openDrop(page: Page, facet: string): Promise<void> {
  const menu = page.locator(`[data-drop-name="${facet}"] [data-drop-menu]`)
  if (await menu.isHidden()) {
    await page.locator(`[data-drop-name="${facet}"] [data-drop-toggle]`).click()
  }
}

async function pick(page: Page, facet: string, value: string): Promise<void> {
  await page.locator(`[data-drop-name="${facet}"] [data-drop-value="${value}"]`).click()
}

async function choose(page: Page, facet: string, value: string): Promise<void> {
  await openDrop(page, facet)
  await pick(page, facet, value)
}

async function closeDrops(page: Page): Promise<void> {
  const open = page.locator('[data-drop-menu]:not([hidden])')
  if ((await open.count()) === 0) return
  const name = await open
    .first()
    .evaluate((el) => el.closest('[data-drop-name]')?.getAttribute('data-drop-name') ?? '')
  if (name) await page.locator(`[data-drop-name="${name}"] [data-drop-toggle]`).click()
}

async function total(page: Page): Promise<number> {
  return Number(await page.locator('[data-stat="total"]').textContent())
}

test('lists seed programs', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByTestId('listing-card').first()).toBeVisible()
})

test('search with no matches shows the empty state', async ({ page }) => {
  await page.goto('/')
  await page.getByLabel(/search/i).fill('zzzz-no-match')
  await expect(page.getByTestId('empty-state')).toBeVisible()
})

test('filters by study level', async ({ page }) => {
  await page.goto('/')
  const before = await total(page)
  await openPanel(page)
  await choose(page, 'level', 'phd')
  await apply(page)
  expect(await total(page)).toBeLessThan(before)
})

test('filters by country', async ({ page }) => {
  await page.goto('/')
  await openPanel(page)
  await choose(page, 'country', 'Germany')
  await apply(page)
  await expect(page.getByTestId('card-daad-epos')).toBeVisible()
  const countries = await page.$$eval('[data-testid="listing-card"] .lp-card__place', (els) =>
    els.map((e) => e.textContent || ''),
  )
  expect(countries.every((c) => c.includes('Germany'))).toBe(true)
})

test('a card states the program funding type when it is known', async ({ page }) => {
  await page.goto('/')
  await page.getByLabel(/search/i).fill('DAAD EPOS')
  const card = page.getByTestId('card-daad-epos')
  await expect(card).toBeVisible()
  await expect(card.getByText(/^Fully funded$/)).toBeVisible()
  await expect(card.getByText('Funding unconfirmed')).toHaveCount(0)
})

test('a missing deadline is rendered as "Not listed", never a date', async ({ page }) => {
  await page.goto('/listing/daad-epos/')
  await expect(page.locator('[data-summary-deadline]')).toHaveText('Not listed')
  await expect(page.locator('[data-summary-deadline] time')).toHaveCount(0)
  await expect(page.locator('[data-summary-status-text]')).toContainText(/Upcoming/i)
})

test('home groups cards open → upcoming → unverified → closed', async ({ page }) => {
  await page.goto('/')
  const order = await page.$$eval('[data-testid="listing-card"]', (els) =>
    els.map((e) => e.getAttribute('data-group') || ''),
  )
  const rank: Record<string, number> = { open: 0, upcoming: 1, unverified: 2, closed: 3 }
  const ranks = [...new Set(order)].map((group) => rank[group])
  expect(ranks).toEqual([...ranks].sort((a, b) => a - b))
  // Pagination shows 24 cards, so the first page may not carry every group.
  expect(order.length).toBeLessThanOrEqual(24)
})

test('a home card names Open, Upcoming or Closed, never Active', async ({ page }) => {
  await page.goto('/')
  const badges = await page.$$eval('[data-cycle-badge]', (els) =>
    els.map((el) => (el.textContent || '').trim()),
  )
  expect(badges).not.toContain('Active')
  expect(badges.length).toBeGreaterThan(0)
})

test('an upcoming card shows its opening date, not days left', async ({ page }) => {
  // The upcoming group is larger than one page and most providers list no
  // opening date, so target a programme whose official page does list one.
  await page.goto('/?cycle=upcoming&q=Schwarzman')
  const card = page.getByTestId('card-schwarzman-college-tsinghua-university')
  await expect(card).toBeVisible()
  const pill = card.locator('[data-countdown][data-countdown-state="upcoming"]')
  await expect(pill).toBeVisible()
  await expect(pill).toContainText(/^Opens \d/)
  await expect(pill).not.toContainText(/days left/)
})

test('a nationality-excluded card warns and shows no countdown', async ({ page }) => {
  await page.goto('/?q=Swedish')
  const card = page.getByTestId('card-swedish-institute-si-government-of-sweden')
  await expect(card).toBeVisible()
  await expect(card.getByText('Not open to Pakistani students')).toBeVisible()
  await expect(card.locator('[data-countdown]')).toHaveCount(0)
})

test('home has no hero stats or proof section', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('.hero__stats')).toHaveCount(0)
  await expect(page.locator('.proof')).toHaveCount(0)
})

test('the filter trigger sits outside the search bar on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 })
  await page.goto('/')

  const trigger = page.locator('[data-filter-open]')
  await expect(trigger).toBeVisible()
  const box = await trigger.boundingBox()
  expect(box!.height).toBeGreaterThanOrEqual(44)
  expect(box!.width).toBeGreaterThanOrEqual(44)
  expect(box!.x + box!.width).toBeLessThanOrEqual(360)

  // The trigger is a sibling of the search bar, never a child of it.
  const nested = await page.evaluate(
    () => !!document.querySelector('.lp-searchbar [data-filter-open]'),
  )
  expect(nested).toBe(false)
})

test('the panel is a centered floating window on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 })
  await page.goto('/')
  await openPanel(page)

  const metrics = await page.locator('[data-filter-panel]').evaluate((el) => {
    const rect = el.getBoundingClientRect()
    return {
      height: rect.height,
      width: rect.width,
      left: rect.left,
      right: rect.right,
      top: rect.top,
      bottom: rect.bottom,
    }
  })
  expect(metrics.height).toBeLessThanOrEqual(681)
  expect(metrics.width).toBeLessThanOrEqual(360)
  expect(metrics.left).toBeGreaterThanOrEqual(0)
  expect(metrics.right).toBeLessThanOrEqual(360)
  expect(metrics.top).toBeGreaterThanOrEqual(0)
  expect(metrics.bottom).toBeLessThanOrEqual(800)
})

test('multi-select works inside one facet and across facets', async ({ page }) => {
  await page.goto('/')
  const before = await total(page)

  await openPanel(page)
  await choose(page, 'cycle', 'upcoming')
  await choose(page, 'trust', 'verified')
  await openDrop(page, 'country')
  await pick(page, 'country', 'Pakistan')
  await pick(page, 'country', 'Germany')
  await openDrop(page, 'level')
  await pick(page, 'level', 'grade-6')
  await pick(page, 'level', 'grade-4')

  // The draft updates the summary but not the feed until Apply.
  await expect(page.locator('[data-filter-summary]')).not.toHaveText('Every scholarship')
  expect(await total(page)).toBe(before)

  await apply(page)
  expect(await total(page)).toBeLessThan(before)

  // Every visible card satisfies every chosen facet.
  const ok = await page.$$eval('[data-testid="listing-card"]', (cards) =>
    cards.every((card) => {
      const group = card.getAttribute('data-group')
      const place = card.querySelector('.lp-card__place')?.textContent ?? ''
      const tags = [...card.querySelectorAll('.lp-tag--level')].map((t) => t.textContent ?? '')
      return (
        group === 'upcoming' &&
        (place.includes('Pakistan') || place.includes('Germany')) &&
        tags.some((t) => /Grade 6|Grade 4/.test(t))
      )
    }),
  )
  expect(ok).toBe(true)
})

test('the panel shows each selected value as a removable chip', async ({ page }) => {
  await page.goto('/')
  await openPanel(page)
  await choose(page, 'cycle', 'upcoming')
  await choose(page, 'cycle', 'open')

  const chips = page.locator('[data-drop-name="cycle"] [data-drop-selected] button')
  await expect(chips).toHaveCount(2)
  await expect(chips.first()).toContainText('Upcoming')

  // Removing one chip leaves the other selection intact.
  await chips.first().click()
  await expect(chips).toHaveCount(1)
  await expect(
    page.locator('[data-drop-name="cycle"] [data-drop-value="upcoming"]'),
  ).toHaveAttribute('aria-pressed', 'false')
  await expect(page.locator('[data-drop-name="trust"] [data-drop-selected]')).toBeHidden()
})

test('options show no per-option counts', async ({ page }) => {
  await page.goto('/')
  await openPanel(page)
  await expect(page.locator('[data-count-for]')).toHaveCount(0)
  await choose(page, 'cycle', 'open')
  await expect(page.locator('[data-filter-summary]')).toContainText('scholarships')
  await apply(page)
  expect(await total(page)).toBeGreaterThan(0)
})

test('chips show the applied filters and remove one at a time', async ({ page }) => {
  await page.goto('/')
  await openPanel(page)
  await choose(page, 'country', 'Germany')
  await apply(page)

  const chips = page.locator('[data-active-filters] .active-filter')
  await expect(chips).toHaveCount(1)
  await expect(chips.first()).toContainText('Germany')

  await chips.first().locator('button').click()
  await expect(chips).toHaveCount(0)
  expect(await total(page)).toBeGreaterThan(0)
})

test('Reset all clears the draft without touching the feed', async ({ page }) => {
  await page.goto('/?country=Germany')
  const before = await total(page)
  expect(before).toBeGreaterThan(0)

  await openPanel(page)
  await page.locator('[data-filter-reset]').click()
  // Reset stages the empty draft: the summary shows the full count.
  const full = await page.evaluate(
    () => JSON.parse(document.getElementById('program-index')!.textContent!).length as number,
  )
  await expect(page.locator('[data-filter-summary]')).toContainText(`${full} scholarships`)
  await page.locator('[data-filter-apply]').click()
  expect(await total(page)).toBeGreaterThan(before)
})

test('sort changes the feed order and the URL', async ({ page }) => {
  await page.goto('/')
  await openPanel(page)
  await choose(page, 'sort', 'name')
  await apply(page)
  await expect.poll(() =>
    page.evaluate(() => new URL(location.href).searchParams.get('sort')),
  ).toBe('name')
})

test('a shared URL restores the same filters', async ({ page }) => {
  await page.goto('/?cycle=upcoming&trust=verified&country=Pakistan')
  const fromUrl = await total(page)

  await openPanel(page)
  await expect(
    page.locator('[data-drop-name="cycle"] [data-drop-value="upcoming"]'),
  ).toHaveAttribute('aria-pressed', 'true')
  await expect(
    page.locator('[data-drop-name="trust"] [data-drop-value="verified"]'),
  ).toHaveAttribute('aria-pressed', 'true')
  await expect(
    page.locator('[data-drop-name="country"] [data-drop-value="Pakistan"]'),
  ).toHaveAttribute('aria-pressed', 'true')
  await page.locator('[data-filter-apply]').click()

  expect(await total(page)).toBe(fromUrl)
})

test('Escape closes the panel and discards the draft', async ({ page }) => {
  await page.goto('/')
  const before = await total(page)
  await openPanel(page)
  await choose(page, 'country', 'Germany')
  await page.keyboard.press('Escape')
  await expect(page.locator('[data-filter-panel]')).toBeHidden()
  expect(await total(page)).toBe(before)
})

test('pagination moves through the feed', async ({ page }) => {
  await page.goto('/')
  const pager = page.locator('[data-testid="pagination"]')
  await expect(pager).toBeVisible()
  const first = await page.locator('[data-testid="page-status"]').textContent()
  await page.locator('[data-testid="next-page"]').click()
  await expect(page.locator('[data-testid="page-status"]')).not.toHaveText(first!)
})

test('there is no separate trust filter control', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('#trust')).toHaveCount(0)
})

test('a card carries one source line, not a trust score', async ({ page }) => {
  await page.goto('/')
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
  await page.goto('/?cycle=closed')
  const badge = page.locator('.status-badge--closed').first()
  await expect(badge).toBeVisible()
  const colour = await badge.evaluate((el) => getComputedStyle(el).backgroundColor)
  const [r, g, b] = colour.match(/\d+/g)!.map(Number)
  expect(r).toBeGreaterThan(g)
  expect(r).toBeGreaterThan(b)
})
test('the feed is server-rendered and never hidden behind a skeleton', async ({ page }) => {
  await page.goto('/', { waitUntil: 'domcontentloaded' })
  // No skeleton in the document at all.
  await expect(page.locator('.lp-skeleton')).toHaveCount(0)
  // The first card is visible before the load event, without waiting for JS.
  await expect(
    page.locator('#listing-grid article[data-testid="listing-card"]').first(),
  ).toBeVisible()
})

test('icons come from one sprite, not repeated inline paths', async ({ page }) => {
  await page.goto('/')
  // The sprite defines every icon exactly once.
  expect(await page.locator('svg.icon-sprite symbol').count()).toBe(27)
  // Cards reference the sprite instead of carrying their own path data.
  expect(await page.locator('article[data-testid="listing-card"] svg use').count()).toBeGreaterThan(100)
  expect(await page.locator('article[data-testid="listing-card"] svg > path').count()).toBe(0)
})

test('the home feed carries no unconfirmed leads', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('article[data-kind="lead"]')).toHaveCount(0)
  // The unverified programs that do exist are still shown honestly.
  await page.goto('/?trust=unverified')
  await expect(
    page.locator('article[data-kind="program"][data-group="unverified"]').first(),
  ).toBeVisible()
})

test('the hero is the only high-priority image and reserves its space', async ({
  page,
}) => {
  await page.goto('/')
  const img = page.locator('.lp-hero-wash img')
  // It is the LCP element: never lazy-load it, and never let anything else
  // compete with it for the first round trip.
  await expect(img).toHaveAttribute('loading', 'eager')
  await expect(img).toHaveAttribute('fetchpriority', 'high')
  await expect(img).toHaveAttribute('width', /^\d+$/)
  await expect(img).toHaveAttribute('height', /^\d+$/)
  await expect(page.locator('.lp-hero-wash source[type="image/avif"]')).toHaveCount(1)
  await expect(page.locator('img[fetchpriority="high"]')).toHaveCount(1)
})

test('card chips stay on one line and the rest open from the +N chip', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 })
  await page.goto('/')

  const card = page.locator('[data-program-id="sindh-girls-stipend"]')
  const more = card.locator('.lp-tag--more')

  // The chip row is clamped by script, so wait for it before measuring.
  await expect(more).toBeVisible()
  await expect(more).toHaveText(/\+\d+/)

  const rows = await card.locator('.lp-card__tags').evaluate((list) => {
    const visible = [...list.querySelectorAll('.lp-tag--level, .lp-tag--funding')].filter(
      (el) => !el.hasAttribute('hidden'),
    )
    return new Set(visible.map((el) => Math.round(el.getBoundingClientRect().top))).size
  })
  expect(rows).toBe(1)

  const hiddenChips = card.locator('.lp-tag--level[hidden], .lp-tag--funding[hidden]')
  expect(await hiddenChips.count()).toBeGreaterThan(0)

  await more.click()
  expect(await hiddenChips.count()).toBe(0)
  // The chip is above the title link that covers the card: pressing it reveals
  // chips instead of navigating.
  expect(page.url()).not.toContain('/listing/')
})
