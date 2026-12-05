import { expect, test } from '@playwright/test'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { formatDate } from '../../src/lib/format'

interface SeedProgram {
  verification: string
  eligibility: { other: string[] }
  guide: { timeline: string[] } | null
  cycles: Array<{ label: string; dates: { deadline: string | null } }>
}

/**
 * Read the same published data the page renders, so a data refresh cannot turn
 * a UI assertion into a false failure.
 */
function seed(programId: string): SeedProgram {
  return JSON.parse(
    readFileSync(path.join(process.cwd(), 'src/data/programs', `${programId}.json`), 'utf8'),
  ) as SeedProgram
}

test('a listing with no application link shows no Apply button', async ({ page }) => {
  await page.goto('/listing/dutch-ministry-of-education-culture-and-science-nuffic/')
  await expect(page.getByRole('link', { name: /^Apply/i })).toHaveCount(0)
  await expect(page.getByText(/No application link listed/i).first()).toBeVisible()
})

test('a closed cycle shows no Apply button', async ({ page }) => {
  await page.goto('/listing/chevening-pakistan/')
  await expect(page.getByRole('link', { name: /^Apply/i })).toHaveCount(0)
  await expect(page.getByText(/Applications are closed for this cycle/i)).toBeVisible()
})

test('a listing never claims the reader is likely eligible', async ({ page }) => {
  await page.goto('/listing/chevening-pakistan/')
  await expect(page.getByText(/likely eligible/i)).toHaveCount(0)
  await expect(page.getByText(/Eligibility is decided by the provider/i)).toBeVisible()
})

test('funding renders from the program record', async ({ page }) => {
  await page.goto('/listing/chevening-pakistan/')
  await expect(page.getByRole('heading', { name: /^Funding$/ })).toBeVisible()
  // The verified record confirms full funding and covered tuition; an
  // unconfirmed stipend is never invented to fill the gap.
  await expect(page.getByText(/^Fully funded$/).first()).toBeVisible()
  await expect(page.getByText(/Tuition fees covered/i).first()).toBeVisible()
})

test('a missing deadline says Not listed, never a guessed date', async ({ page }) => {
  await page.goto('/listing/daad-epos/')
  await expect(page.getByText('Not listed').first()).toBeVisible()
})

test('an upcoming cycle never claims applications are open now', async ({ page }) => {
  await page.goto('/listing/dalda-foundation-trust/')
  await expect(page.locator('[data-summary-status-text]')).toHaveText('Upcoming')
  await expect(page.locator('[data-summary-apply]')).toHaveText('Not open yet')
  // The application page is still one click away, but the label says what it is.
  await expect(page.locator('.apply-bar .button--primary')).toContainText(
    'Open the Annual application page',
  )
})

test('an unverified listing never renders its reported deadline as a date', async ({ page }) => {
  // KAUST is unverified and carries a reported deadline, so the gate is live.
  const program = seed('king-abdullah-university-of-science-and-technology-kaust')
  const reported = program.cycles
    .map((cycle) => cycle.dates.deadline)
    .filter((deadline): deadline is string => deadline !== null)

  expect(program.verification).toBe('unverified')
  expect(reported.length).toBeGreaterThan(0)

  await page.goto('/listing/king-abdullah-university-of-science-and-technology-kaust/')
  await expect(page.locator('[data-summary-deadline]')).toHaveText('Not listed')
  await expect(page.locator('.status-panel__deadline-value').first()).toHaveText('Not listed')
  for (const deadline of reported) {
    await expect(page.locator(`time[datetime="${deadline}"]`)).toHaveCount(0)
  }
  await expect(page.locator('.timeline-list time')).toHaveCount(0)
})

test('one source panel replaces the per-fact trust UI', async ({ page }) => {
  await page.goto('/listing/chevening-pakistan/')
  const panel = page.locator('.sources-panel')
  await expect(panel.getByText(/Where this comes from \(\d+\)/)).toBeVisible()

  await panel.locator('summary').click()
  const links = panel.locator('.sources-panel__link')
  await expect(links.first()).toBeVisible()
  expect(await links.count()).toBeGreaterThan(0)

  // A source without a title names the page by its path; it must never print
  // the host twice on the same row.
  const lines = await links.evaluateAll((els) =>
    els.map((el) =>
      [...el.querySelectorAll('span')]
        .map((span) => (span.textContent ?? '').trim())
        .filter((text) => text.length > 0),
    ),
  )
  for (const row of lines) {
    if (row.length > 1) expect(row[0]).not.toBe(row[1])
  }

  for (const href of await links.evaluateAll((els) =>
    els.map((e) => (e as HTMLAnchorElement).getAttribute('href') ?? ''),
  )) {
    expect(href).toMatch(/^https:\/\//)
  }

  await expect(page.getByText(/How we checked/i)).toHaveCount(0)
  await expect(page.getByText(/Trust \d+\/100/)).toHaveCount(0)
})

test('guide, documents, and sources render', async ({ page }) => {
  await page.goto('/listing/daad-epos/')
  await expect(page.getByRole('heading', { name: /how to apply/i })).toBeVisible()
  await expect(page.getByRole('heading', { name: /^documents$/i })).toBeVisible()
  await expect(page.getByText(/Where this comes from/i).first()).toBeVisible()
})

test('tracker save persists across reload', async ({ page }) => {
  await page.goto('/listing/chevening-pakistan/')
  await page.getByRole('button', { name: /save/i }).click()
  await page.reload()
  await expect(page.getByText(/saved/i).first()).toBeVisible()
})

test('archived-only program page shows a closed cycle and no Apply button', async ({ page }) => {
  await page.goto('/listing/commonwealth-pakistan-2025/')
  await expect(page.getByText(/closed/i).first()).toBeVisible()
  await expect(page.getByRole('link', { name: /^Apply/i })).toHaveCount(0)
})

test('share link is hydrated in every cycle panel', async ({ page }) => {
  await page.goto('/listing/erasmus-mundus-joint-masters/')
  const panels = page.locator('[data-cycle-panel]')
  const panelCount = await panels.count()
  const links = page.locator('[data-share-link]')
  await expect(links).toHaveCount(panelCount)
  const hrefs = await links.evaluateAll((els) => els.map((e) => (e as HTMLAnchorElement).getAttribute('href') ?? ''))
  for (const href of hrefs) {
    expect(href).toMatch(/^https:\/\/wa\.me\/\?text=/)
    expect(href).toContain('erasmus-mundus-joint-masters')
  }
})

test('the detail page uses the landing shell and answer-first summary', async ({ page }) => {
  await page.goto('/listing/chevening-pakistan/')

  await expect(page.locator('body')).toHaveClass(/landing-page/)
  await expect(page.locator('body')).toHaveClass(/listing-page/)
  await expect(page.locator('.site-header')).toHaveClass(/site-header--landing/)
  await expect(page.locator('.detail-summary__title')).toHaveText(/Chevening/)
  await expect(page.locator('.detail-answer')).toHaveCount(3)
  await expect(page.locator('.detail-summary__flag')).toBeVisible()
  await expect(page.locator('.sources-panel')).toBeVisible()

  const family = await page.locator('body').evaluate((el) => getComputedStyle(el).fontFamily)
  expect(family).toContain('Inter Variable')
})

test('a rich listing renders the permanent reading sections', async ({ page }) => {
  await page.goto('/listing/daad-epos/')
  for (const name of [/key dates/i, /funding/i, /eligibility/i, /documents/i, /how to apply/i]) {
    await expect(page.getByRole('heading', { name })).toBeVisible()
  }
  await expect(page.locator('.funding-panel__value')).toHaveText('€992')
  await expect(page.getByText('€992 a month')).toBeVisible()
  await expect(page.getByText('Tuition fees covered')).toBeVisible()
  await expect(page.getByText('Travel allowance')).toBeVisible()
  await expect(page.getByText('Good to know')).toBeVisible()
})

test('a sparse listing omits sections it has no data for', async ({ page }) => {
  await page.goto('/listing/knight-hennessy-scholars-stanford/')
  await expect(page.getByRole('heading', { name: /key dates/i })).toBeVisible()
  await expect(page.getByRole('heading', { name: /documents/i })).toHaveCount(0)
  await expect(page.getByRole('heading', { name: /how to apply/i })).toHaveCount(0)
  await expect(page.getByRole('heading', { name: /more from the official page/i })).toHaveCount(0)
  const emptyBodies = await page.locator('.section-card__body').evaluateAll((els) =>
    els.filter((el) => (el.textContent ?? '').trim().length === 0).length,
  )
  expect(emptyBodies).toBe(0)
})

test('eligibility omits missing facts instead of printing Not listed rows', async ({ page }) => {
  await page.goto('/listing/chevening-pakistan/')
  await expect(page.getByText('Minimum marks', { exact: true })).toHaveCount(0)
  await expect(page.getByText('English test', { exact: true })).toHaveCount(0)
  await expect(page.getByText(/Eligibility is decided by the provider/i)).toBeVisible()
})

test('eligibility names the country, not the stored ISO code', async ({ page }) => {
  await page.goto('/listing/daad-epos/')
  const openTo = page.locator('.elig-meta__item', { hasText: 'Open to' }).locator('.elig-meta__value')
  await expect(openTo).toHaveText('Pakistan')
})

test('a cycle with no dates shows one honest deadline cell, not four empty ones', async ({
  page,
}) => {
  await page.goto('/listing/daad-epos/')
  const cells = page.locator('.timeline-list > div')
  await expect(cells).toHaveCount(1)
  await expect(cells.first()).toContainText('Deadline')
  await expect(cells.first()).toContainText('Not listed')
  await expect(page.getByText('No other dates are listed for this cycle.')).toBeVisible()
})

test('other requirements render as separate rows, never a run-on paragraph', async ({
  page,
}) => {
  const requirements = seed('daad-epos').eligibility.other
  await page.goto('/listing/daad-epos/')
  const rows = page.locator('.requirement-list > li')
  await expect(rows).toHaveCount(requirements.length)
  for (const [index, requirement] of requirements.entries()) {
    await expect(rows.nth(index)).toHaveText(requirement)
  }
})

test('the provider timeline appears when it exists', async ({ page }) => {
  // Read the published timeline, so a data refresh cannot turn this into a
  // false failure. The first step is the one a reader needs now.
  const timeline = seed('tempus-public-foundation-ministry-of-foreign-affairs-and-tra').guide?.timeline ?? []
  expect(timeline.length).toBeGreaterThan(0)

  await page.goto('/listing/tempus-public-foundation-ministry-of-foreign-affairs-and-tra/')
  // Every cycle panel is server-rendered; assert against the one on screen.
  const panel = page.locator('[data-cycle-panel]:visible').first()
  await expect(panel.getByText('What happens next')).toBeVisible()
  await expect(panel.getByText(timeline[0]!)).toBeVisible()
})

test('a 74-field list does not overflow at 360px', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 })
  await page.goto('/listing/punjab-higher-education-department-phec/')
  await expect(page.getByText(/Fields of study/i)).toBeVisible()
  const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth)
  expect(scrollWidth).toBeLessThanOrEqual(360)
})

test('the reading rail and jump links only point at rendered sections', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/listing/knight-hennessy-scholars-stanford/')

  const links = page.locator('.detail-toc a')
  expect(await links.count()).toBeGreaterThan(0)
  for (const href of await links.evaluateAll((els) =>
    els.map((el) => (el as HTMLAnchorElement).getAttribute('href') ?? ''),
  )) {
    expect(href.startsWith('#')).toBe(true)
    await expect(page.locator(href)).toHaveCount(1)
  }

  // A program with two cycles renders one rail per panel; only the active
  // panel is visible, so scope the assertion to that rail.
  const rail = await page
    .locator('.detail-rail:visible')
    .first()
    .evaluate((el) => getComputedStyle(el).position)
  expect(rail).toBe('sticky')
})

test('the mobile jump list appears and the rail follows the reading sheet', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/listing/chevening-pakistan/')

  await expect(page.locator('.detail-jump')).toBeVisible()
  const sheet = await page.locator('.detail-sheet').boundingBox()
  const rail = await page.locator('.detail-rail').boundingBox()
  expect(sheet!.y).toBeLessThan(rail!.y)
})

test('changing cycle updates the summary and keeps panels readable without JS', async ({
  page,
  browser,
}) => {
  const [current, next] = seed('iba-karachi-nthp').cycles
  expect(current?.dates.deadline).not.toBeNull()
  expect(next?.dates.deadline).not.toBeNull()
  const currentDeadline = formatDate(current!.dates.deadline!)
  const nextDeadline = formatDate(next!.dates.deadline!)

  await page.goto('/listing/iba-karachi-nthp/')
  await page.getByRole('tab', { name: next!.label }).click()
  await expect(page.locator('[data-summary-deadline]').first()).toHaveText(nextDeadline)

  const noJs = await browser.newContext({ javaScriptEnabled: false })
  const noJsPage = await noJs.newPage()
  await noJsPage.goto('/listing/iba-karachi-nthp/')
  await expect(noJsPage.getByText(currentDeadline).first()).toBeVisible()
  await expect(noJsPage.getByText(nextDeadline).first()).toBeVisible()
  await noJs.close()
})

test('an open cycle with a real URL shows one primary Apply action', async ({ page }) => {
  await page.goto('/listing/fauji-foundation-pakistan/')
  await expect(page.getByRole('link', { name: /^Apply/i })).toBeVisible()
  const visiblePrimary = await page.locator('.button--primary').evaluateAll((els) =>
    els.filter((el) => el.getClientRects().length > 0).length,
  )
  expect(visiblePrimary).toBe(1)
})
