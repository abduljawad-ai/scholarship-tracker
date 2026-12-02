import { expect, test } from '@playwright/test'

test('a listing with no application link shows no Apply button', async ({ page }) => {
  await page.goto('/listing/commonwealth-shared-scholarships/')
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
  expect(family).toContain('DM Sans')
})

test('a rich listing renders the permanent reading sections', async ({ page }) => {
  await page.goto('/listing/daad-epos/')
  for (const name of [/key dates/i, /funding/i, /eligibility/i, /documents/i, /how to apply/i]) {
    await expect(page.getByRole('heading', { name })).toBeVisible()
  }
  await expect(page.getByText('What is covered')).toBeVisible()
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

test('the provider timeline appears when it exists', async ({ page }) => {
  await page.goto('/listing/tempus-public-foundation-ministry-of-foreign-affairs-and-tra/')
  await expect(page.getByText('What happens next')).toBeVisible()
  await expect(page.getByText('First selection point')).toBeVisible()
})

test('a 74-field list does not overflow at 360px', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 })
  await page.goto('/listing/punjab-higher-education-department-phec/')
  await expect(page.getByText(/Fields of study/i)).toBeVisible()
  const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth)
  expect(scrollWidth).toBeLessThanOrEqual(360)
})
