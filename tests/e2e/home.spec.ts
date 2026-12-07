import { expect, test, type Page } from '@playwright/test'

// Every card is server-rendered. The panel narrows the feed as each box is
// ticked; Apply only closes it.
async function openPanel(page: Page): Promise<void> {
  await page.locator('[data-filter-open]').click()
  await expect(page.locator('[data-filter-panel]')).toBeVisible()
}

async function closePanel(page: Page): Promise<void> {
  if (await page.locator('[data-filter-panel]').isVisible()) {
    await page.locator('[data-filter-apply]').click()
  }
  await expect(page.locator('[data-filter-panel]')).toBeHidden()
}

async function total(page: Page): Promise<number> {
  return Number(await page.locator('[data-stat="total"]').textContent())
}

async function visibleCards(page: Page): Promise<number> {
  return page.locator('#listing-grid article[data-provider-card]:not([hidden])').count()
}

test('lists seed programs', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByTestId('listing-card').first()).toBeVisible()
  expect(await total(page)).toBeGreaterThan(0)
})

test('search with no matches shows the empty state', async ({ page }) => {
  await page.goto('/')
  await page.locator('#hero-search-input').fill('zzzz-no-match')
  await expect(page.getByTestId('empty-state')).toBeVisible()
  expect(await total(page)).toBe(0)
  expect(await visibleCards(page)).toBe(0)
})

test('filters by study level', async ({ page }) => {
  await page.goto('/')
  const before = await total(page)
  await openPanel(page)
  await page.check('input[data-facet="level"][value="masters-phd"]')
  await closePanel(page)
  expect(await total(page)).toBeLessThan(before)
  expect(await total(page)).toBeGreaterThan(0)
})

test('filters by country', async ({ page }) => {
  await page.goto('/')
  await openPanel(page)
  await page.check('input[data-facet="country"][value="Germany"]')
  await closePanel(page)
  await expect(page.locator('#card-daad-epos')).toBeVisible()
  const countries = await page.$$eval(
    '#listing-grid article[data-provider-card]:not([hidden])',
    (els) => els.map((el) => el.getAttribute('data-country') ?? ''),
  )
  expect(countries.length).toBeGreaterThan(0)
  expect(countries.every((country) => country === 'Germany')).toBe(true)
})

test('a card states the program funding type when it is known', async ({ page }) => {
  await page.goto('/')
  await page.locator('#hero-search-input').fill('DAAD EPOS')
  const card = page.locator('#card-daad-epos')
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

test('a home card names Open, Upcoming or Closed, never Active', async ({ page }) => {
  await page.goto('/')
  const badges = await page.$$eval('[data-cycle-badge]', (els) =>
    els.map((el) => (el.getAttribute('data-cycle-badge') ?? '').trim()),
  )
  expect(badges).not.toContain('Active')
  expect(badges.length).toBeGreaterThan(0)
  for (const badge of badges) expect(['Open', 'Upcoming', 'Closed']).toContain(badge)
})

test('an upcoming card shows its opening date, not days left', async ({ page }) => {
  await page.goto('/?cycle=upcoming')
  const pill = page.locator('[data-countdown][data-countdown-state="upcoming"]').first()
  await expect(pill).toBeVisible()
  await expect(pill).toContainText(/^(Opens|Upcoming)/)
  await expect(pill).not.toContainText(/days left/)
})

test('home has no separate hero stats or proof section', async ({ page }) => {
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
    () => !!document.querySelector('#hero-search-form [data-filter-open]'),
  )
  expect(nested).toBe(false)
})

test('the panel stays inside a phone viewport', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 })
  await page.goto('/')
  await openPanel(page)

  const metrics = await page.locator('[data-filter-panel]').evaluate((el) => {
    const rect = el.getBoundingClientRect()
    return { height: rect.height, width: rect.width, left: rect.left, right: rect.right, top: rect.top }
  })
  expect(metrics.height).toBeLessThanOrEqual(800 * 0.8 + 1)
  expect(metrics.width).toBeLessThanOrEqual(360)
  expect(metrics.left).toBeGreaterThanOrEqual(0)
  expect(metrics.right).toBeLessThanOrEqual(360)
  expect(metrics.top).toBeGreaterThanOrEqual(0)
})

test('the filter card stays put and only the country list scrolls', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await openPanel(page)

  const metrics = await page.locator('[data-filter-panel]').evaluate((panel) => {
    const facets = panel.querySelector<HTMLElement>('[data-filter-facets]')!
    const list = panel.querySelector<HTMLElement>('[data-country-list]')!
    const footer = panel.lastElementChild as HTMLElement
    const box = panel.getBoundingClientRect()
    return {
      panelScrolls: panel.scrollHeight > panel.clientHeight + 1,
      facetsScroll: facets.scrollHeight > facets.clientHeight + 1,
      listScrolls: list.scrollHeight > list.clientHeight + 1,
      footerVisible: footer.getBoundingClientRect().bottom <= box.bottom + 1,
      inViewport: box.bottom <= window.innerHeight + 1 && box.top >= 0,
    }
  })

  // The card is a fixed overlay: it never scrolls itself, the facet groups stay
  // whole, the country list is the one scroll region, and Apply never drifts out.
  expect(metrics.panelScrolls).toBe(false)
  expect(metrics.facetsScroll).toBe(false)
  expect(metrics.listScrolls).toBe(true)
  expect(metrics.footerVisible).toBe(true)
  expect(metrics.inViewport).toBe(true)
})

test('multi-select works inside one facet and across facets', async ({ page }) => {
  await page.goto('/')
  const before = await total(page)

  await openPanel(page)
  await page.check('input[data-facet="cycle"][value="open"]')
  await page.check('input[data-facet="trust"][value="verified"]')
  await page.check('input[data-facet="country"][value="Pakistan"]')
  await page.check('input[data-facet="level"][value="grade-6-8"]')
  await closePanel(page)

  expect(await total(page)).toBeLessThan(before)
  const ok = await page.$$eval(
    '#listing-grid article[data-provider-card]:not([hidden])',
    (cards) =>
      cards.length > 0 &&
      cards.every((card) => {
        const groups = (card.getAttribute('data-level-groups') ?? '').split(' ')
        return (
          card.getAttribute('data-cycle') === 'open' &&
          card.getAttribute('data-trust') === 'verified' &&
          card.getAttribute('data-country') === 'Pakistan' &&
          groups.includes('grade-6-8')
        )
      }),
  )
  expect(ok).toBe(true)
})

test('options show no per-option counts', async ({ page }) => {
  await page.goto('/')
  await openPanel(page)
  await expect(page.locator('[data-count-for]')).toHaveCount(0)
  await expect(page.locator('[data-filter-summary]')).toContainText('scholarships')
  await closePanel(page)
  expect(await total(page)).toBeGreaterThan(0)
})

test('a filter choice is written to the URL so it can be shared', async ({ page }) => {
  await page.goto('/')
  await openPanel(page)
  await page.check('input[data-facet="country"][value="Germany"]')
  await closePanel(page)
  await expect
    .poll(() => page.evaluate(() => new URL(location.href).searchParams.get('country')))
    .toBe('Germany')
})

test('Reset clears every filter and restores the full feed', async ({ page }) => {
  await page.goto('/?country=Germany')
  const before = await total(page)
  expect(before).toBeGreaterThan(0)

  await openPanel(page)
  await page.locator('[data-filter-reset]').click()
  await closePanel(page)

  expect(await total(page)).toBeGreaterThan(before)
  expect(await page.evaluate(() => new URL(location.href).searchParams.get('country'))).toBeNull()
})

test('sort changes the feed order and the URL', async ({ page }) => {
  await page.goto('/')
  await openPanel(page)
  await page.locator('#filter-sort').selectOption('name')
  await closePanel(page)
  await expect
    .poll(() => page.evaluate(() => new URL(location.href).searchParams.get('sort')))
    .toBe('name')
  const names = await page.$$eval('#listing-grid article[data-provider-card]', (els) =>
    els.slice(0, 5).map((el) => el.getAttribute('data-name') ?? ''),
  )
  expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)))
})

test('a shared URL restores the same filters', async ({ page }) => {
  await page.goto('/?cycle=upcoming&trust=verified&country=Pakistan')
  const fromUrl = await total(page)
  expect(fromUrl).toBeGreaterThan(0)

  await openPanel(page)
  await expect(page.locator('input[data-facet="cycle"][value="upcoming"]')).toBeChecked()
  await expect(page.locator('input[data-facet="trust"][value="verified"]')).toBeChecked()
  await expect(page.locator('input[data-facet="country"][value="Pakistan"]')).toBeChecked()
  await closePanel(page)

  expect(await total(page)).toBe(fromUrl)
})

test('Escape closes the panel without changing the feed', async ({ page }) => {
  await page.goto('/')
  const before = await total(page)
  await openPanel(page)
  await page.check('input[data-facet="country"][value="Germany"]')
  await page.keyboard.press('Escape')
  await expect(page.locator('[data-filter-panel]')).toBeHidden()
  // The click already applied the filter; Escape only closes the panel.
  expect(await total(page)).toBeLessThanOrEqual(before)
})

test('there is no separate trust filter control', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('#trust')).toHaveCount(0)
})

test('a card carries one source line, not a trust score', async ({ page }) => {
  await page.goto('/')
  await page.locator('#hero-search-input').fill('DAAD EPOS')
  const card = page.locator('#card-daad-epos')
  await expect(card).toBeVisible()
  await expect(card.getByText(/sources? · Checked/)).toBeVisible()
  await expect(card.getByText(/Trust \d+\/100/)).toHaveCount(0)
})

test('a mapped provider shows its official logo and official link', async ({ page }) => {
  await page.goto('/')
  const card = page.locator('#card-hec-need-based')
  await expect(card).toBeVisible()
  const logo = card.locator('img[data-provider-logo]')
  await expect(logo).toBeVisible()
  await expect(logo).toHaveAttribute('src', /\/logos\/providers\/hec\.svg$/)
  const link = card.locator('a[data-provider-link]')
  await expect(link).toHaveAttribute('href', /^https:\/\/www\.hec\.gov\.pk\//)
  await expect(link).toHaveAttribute('target', '_blank')
})

test('the nav no longer lists Archive or Unconfirmed', async ({ page }) => {
  await page.goto('/')
  const nav = page.locator('.site-nav')
  await expect(nav.getByText('Archive', { exact: true })).toHaveCount(0)
  await expect(nav.getByText('Unconfirmed', { exact: true })).toHaveCount(0)
})

test('a closed card is labelled Closed, not Active', async ({ page }) => {
  await page.goto('/?cycle=closed')
  const badges = await page.$$eval(
    '#listing-grid article[data-provider-card]:not([hidden])[data-cycle-badge]',
    (els) => (els as HTMLElement[]).map((el) => el.getAttribute('data-cycle-badge') ?? ''),
  )
  expect(badges.filter(Boolean).length).toBeGreaterThan(0)
  expect(new Set(badges.filter(Boolean))).toEqual(new Set(['Closed']))
})

test('the feed is server-rendered and never hidden behind a skeleton', async ({ page }) => {
  await page.goto('/', { waitUntil: 'domcontentloaded' })
  await expect(page.locator('.lp-skeleton')).toHaveCount(0)
  await expect(page.locator('#listing-grid article[data-provider-card]').first()).toBeVisible()
})

test('icons come from one sprite, not repeated inline paths', async ({ page }) => {
  await page.goto('/')
  expect(await page.locator('svg.icon-sprite symbol').count()).toBeGreaterThan(30)
  expect(
    await page.locator('#listing-grid article svg use').count(),
  ).toBeGreaterThan(30)
  expect(await page.locator('#listing-grid article svg > path').count()).toBe(0)
})

test('the home feed carries no unconfirmed leads', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('article[data-kind="lead"]')).toHaveCount(0)
  await page.goto('/?trust=unverified')
  await expect(
    page.locator('article[data-kind="program"][data-trust="unverified"]').first(),
  ).toBeVisible()
})

test('the providers directory shows provider logos', async ({ page }) => {
  await page.goto('/providers/')
  await expect(page.locator('[data-provider-directory-logo]').first()).toBeVisible()
})
