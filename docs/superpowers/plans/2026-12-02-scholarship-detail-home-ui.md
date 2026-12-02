# Scholarship Detail Page Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rebuild `/listing/[slug]/` in the shipped home visual language, with permanent facts in fixed sections and new AI facts rendered readably through the flexible body.

**Architecture:** One page shell: green summary card → source proof → cycle selector → reading sheet + sticky rail. All sections are generated from the data that exists, so sparse programs do not leave empty cards. Flexible `details` blocks render through a normalizer that accepts known blocks and degrades unknown shapes into readable text, lists, or key-value rows.

**Tech Stack:** Astro 7, TypeScript, vanilla CSS under `.listing-page`, Playwright, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-02-scholarship-detail-home-ui-design.md`

## Global Constraints

- Body must be `landing-page listing-page`; header variant must be `landing`.
- Use DM Sans, `--lp-*` tokens, local `public/flags/*.svg`, and the existing shared menu/theme/footer.
- Do not add raw hex colours to components; use the landing tokens.
- No horizontal overflow at 360, 768, 1024, or 1440px.
- Every standalone target is at least 44×44px; inline prose links are exempt.
- Only one saturated primary action per viewport. Apply appears only when `canApply(cycle)` is true and a real apply URL exists.
- Missing deadline reads "Not listed"; missing funding reads "Not confirmed". Never invent or guess either.
- Omit empty sections and empty jump-list links. Do not render `null` rows.
- The page remains fully readable without JavaScript; tabs, tracker, and summary sync are enhancements.
- Do not change archive, leads, home, tracker storage, the trust model, or add top-level fields to `ProgramSchema`.
- Flexible AI facts belong in `details`; render escaped text only, never raw HTML.
- Run `npm run typecheck`, `npm test`, `npm run build`, and the relevant Playwright tests before each commit.

## Review Focus

1. A sparse program (no guide, no benefits, no extra rules) must have no empty sections, no dead jump links, and no blank reply fields.
2. A 104-character title, 74-field list, or wide table at 360px must wrap or scroll internally without creating page overflow.
3. A multi-cycle program must keep its summary and selected cycle in sync, and must remain readable with JavaScript disabled.
4. A missing deadline or unknown funding must never appear as a blank value or an invented date/amount.
5. A closed or URL-less cycle must not show Apply, and the page must never render two visible primary buttons.

---

### Task 1: Landing shell and answer-first summary

**Files:**
- Create: `src/styles/listing.css`
- Modify: `src/pages/listing/[slug].astro`
- Test: `tests/e2e/listing.spec.ts`

**Interfaces:**
- Consumes: existing `program`, `defaultCycle`, `headPill`, `headDeadlineAnswer`, `headDeadlineNote`, `headFundingAnswer`, `headFundingNote`, `headApplyAnswer`, `headApplyNote`, `sources`, `lastCheckedIso()`.
- Produces: classes `.listing-page`, `.detail-page`, `.detail-summary`, `.detail-summary__badges`, `.detail-summary__title`, `.detail-summary__chips`, `.detail-summary__answers`, `.detail-answer`, `.detail-summary__flag`.

- [ ] **Step 1: Write the failing shell test**

Add to `tests/e2e/listing.spec.ts`:

```ts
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
```

- [ ] **Step 2: Run it and verify it fails**

Run: `npx playwright test tests/e2e/listing.spec.ts --grep "landing shell"`

Expected: FAIL — `.detail-summary__title` or `.listing-page` is missing.

- [ ] **Step 3: Implement the shell and summary**

In `src/pages/listing/[slug].astro`:

- Add `import '../../styles/listing.css'`.
- Import `countryFlagCode` from `../../lib/country`.
- Pass `bodyClass="landing-page listing-page"` and `headerVariant="landing"` to `BaseLayout`.
- Wrap the page content in `<article class="detail-page">`.
- Replace the old `.listing-head` block with `.detail-summary`:
  - `.detail-summary__badges`: cycle status, optional Unverified badge, country flag + country, last-updated text.
  - `.eyebrow`: provider type + country.
  - `h1.detail-summary__title`.
  - `.detail-summary__provider`.
  - `.detail-summary__chips`: funding chip, funded-level chips, country chip.
  - `.detail-summary__answers` with three `.detail-answer` blocks using the existing deadline/funding/apply answers and notes.
  - `.detail-summary__meta`: last-updated, official-page link.
- Use `countryFlagCode(program.country)` and render `/flags/${code}.svg` with the existing `.chip__flag` treatment; fall back to the pin icon when the country is a region.
- Keep `SourcesPanel` directly below the summary.
- Create `src/styles/listing.css` with `.listing-page` layout, summary card, answer strip, chips, and source-panel overrides. Use only `--lp-*`/shared tokens.

- [ ] **Step 4: Run the test and typecheck**

Run:

```bash
npm run typecheck
npx playwright test tests/e2e/listing.spec.ts --grep "landing shell"
```

Expected: typecheck 0 errors; 1 test passed.

- [ ] **Step 5: Capture the three viewports and check overflow**

Run a preview build and check `/listing/chevening-pakistan/` at 360, 768, and 1440. Use the existing Playwright/design helper if available; otherwise run a one-off script and assert `document.documentElement.scrollWidth <= viewport.width`.

- [ ] **Step 6: Commit**

```bash
git add src/pages/listing/[slug].astro src/styles/listing.css tests/e2e/listing.spec.ts
git commit -m "feat: put the scholarship page on the landing shell"
```

---

### Task 2: Data-driven reading sections

**Files:**
- Create: `src/lib/detail.ts`
- Modify: `src/pages/listing/[slug].astro`
- Modify: `src/components/SectionCard.astro`
- Modify: `src/components/StepsSection.astro`
- Test: `tests/unit/detail-sections.test.ts`
- Test: `tests/e2e/listing.spec.ts`

**Interfaces:**
- Produces:
  - `buildEligibilityRows(eligibility: Program['eligibility']): Array<{ label: string; value: string }>`
  - `summarizeFields(fields: string[], limit?: number): { visible: string[]; hidden: string[] }`
  - `hasGuideContent(guide: Program['guide']): boolean`
- Consumes: `studyLevelLabel` from `src/lib/format.ts`.

- [ ] **Step 1: Write the failing unit test**

Create `tests/unit/detail-sections.test.ts` with assertions for:

```ts
expect(
  buildEligibilityRows({
    nationalities: ['PK'],
    ageMax: 30,
    minDegree: 'bachelor',
    minMarks: null,
    englishTest: 'IELTS',
    experienceYears: null,
    other: [],
  }),
).toEqual([
  { label: 'Maximum age', value: '30 or under' },
  { label: 'Minimum degree', value: "Bachelor's" },
  { label: 'English test', value: 'IELTS' },
])

expect(summarizeFields(['A', 'B', 'C', 'D', 'E', 'F', 'G'], 6)).toEqual({
  visible: ['A', 'B', 'C', 'D', 'E', 'F'],
  hidden: ['G'],
})

expect(hasGuideContent({ steps: [], documents: [], tips: [], timeline: [] })).toBe(false)
expect(hasGuideContent({ steps: [], documents: [], tips: [], timeline: ['Result in June'] })).toBe(true)
```

- [ ] **Step 2: Run it and verify it fails**

Run: `npx vitest run tests/unit/detail-sections.test.ts`

Expected: FAIL — module/function not found.

- [ ] **Step 3: Implement the helpers**

Create `src/lib/detail.ts`. `buildEligibilityRows` returns only non-null facts, in the order age, degree, marks, English, experience. `summarizeFields` slices at `limit` (default 6). `hasGuideContent` checks all four guide arrays.

Modify `src/components/SectionCard.astro` to accept an optional `sectionKey?: string` prop and add `data-detail-section={sectionKey}` to the rendered `<section>`.

Modify `src/components/StepsSection.astro` to accept `timeline?: string[]` and render "What happens next" as a `.detail-list` when present. The "No application steps are listed" caveat renders only when `steps`, `tips`, and `timeline` are all empty.

- [ ] **Step 4: Write the failing section tests**

Add to `tests/e2e/listing.spec.ts`:

```ts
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
  await expect(page.getByText('Minimum marks')).toHaveCount(0)
  await expect(page.getByText('English test')).toHaveCount(0)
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
```

- [ ] **Step 5: Run them and verify they fail**

Run: `npx playwright test tests/e2e/listing.spec.ts --grep "reading sections|sparse listing|eligibility omits|provider timeline|74-field"`

Expected: FAIL — the new headings/helpers are not implemented.

- [ ] **Step 6: Implement the sections**

In the page, compute per program/cycle:

- `eligibilityRows = buildEligibilityRows(program.eligibility)`
- `fieldSummary = summarizeFields(program.fields)`
- `guideHasContent = hasGuideContent(program.guide)`
- `showFunding = program.funding.type !== 'unknown' || program.funding.otherBenefits.length > 0`
- `showEligibility = ...` true when nationality, stage, level, field, requirement, or other-rule data exists.
- `showDocuments = guide.documents.length > 0`
- `showGuide = guideHasContent || applyUrl !== null`

Render the reading sheet in this order: Key dates, Funding, Eligibility, Documents, How to apply. Use `SectionCard` with `sectionKey` values `dates`, `funding`, `eligibility`, `documents`, `guide`.

Eligibility content:

- "Open to" line from nationalities.
- "Applying from" from `applicantStages`.
- "Award level" from `fundedLevels`.
- "Fields of study" from `summarizeFields`; if hidden fields exist, put them in a `<details>` disclosure.
- A `<dl class="detail-facts">` for `eligibilityRows` only.
- `program.eligibility.other` as a list under "Other requirements".
- Keep `EligibilityNote` at the end.

Funding content: funding badge, tuition row, stipend row only when present, "What is covered" list only when benefits exist. When funding is unknown and there are no benefits, do not render an empty funding box.

Guide content: `StepsSection` with `steps`, `tips`, `timeline`; when there are no guide items but `applyUrl` exists, render one honest line linking to the official application page.

- [ ] **Step 7: Run the unit and E2E tests**

Run:

```bash
npm run typecheck
npx vitest run tests/unit/detail-sections.test.ts
npx playwright test tests/e2e/listing.spec.ts
```

Expected: all new tests pass; existing listing tests still pass.

- [ ] **Step 8: Commit**

```bash
git add src/lib/detail.ts src/components/SectionCard.astro src/components/StepsSection.astro src/pages/listing/[slug].astro tests/unit/detail-sections.test.ts tests/e2e/listing.spec.ts
git commit -m "feat: render scholarship sections from available data"
```

---

### Task 3: Flexible body for new AI facts

**Files:**
- Modify: `src/lib/details.ts`
- Modify: `src/components/DetailBlocks.astro`
- Modify: `src/styles/listing.css`
- Test: `tests/unit/detail-blocks.test.ts`

**Interfaces:**
- Produces:
  - `type DetailBlockView` with `heading | paragraph | bullets | key-values | table` variants.
  - `normalizeDetailBlocks(blocks: unknown): DetailBlockView[]`.
- Consumes: existing `DetailBlock` schema types.

- [ ] **Step 1: Write the failing normalizer tests**

Replace/extend `tests/unit/detail-blocks.test.ts` with assertions that:

```ts
expect(
  normalizeDetailBlocks([
    { type: 'heading', heading: 'Seats' },
    { type: 'paragraph', text: 'Twelve places.' },
    { type: 'bullets', items: ['CNIC', 'Transcript'], ordered: true },
    { type: 'key-values', rows: [['Seats', '12']] },
    { type: 'table', columns: ['Year', 'Places'], rows: [['2027', '12']] },
  ]),
).toEqual([...the five matching view objects...])

expect(normalizeDetailBlocks([
  { type: 'timeline', heading: 'Selection', events: ['Shortlist', 'Interview'] },
])).toEqual([
  { type: 'key-values', heading: 'Selection', rows: [['Events', 'Shortlist, Interview']] },
])

expect(normalizeDetailBlocks(['A plain fact'])).toEqual([
  { type: 'paragraph', text: 'A plain fact' },
])

expect(normalizeDetailBlocks(null)).toEqual([])
```

- [ ] **Step 2: Run it and verify it fails**

Run: `npx vitest run tests/unit/detail-blocks.test.ts`

Expected: FAIL — `normalizeDetailBlocks` is not exported.

- [ ] **Step 3: Implement the normalizer**

In `src/lib/details.ts`:

- Add the `DetailBlockView` union.
- Implement `normalizeDetailBlocks(blocks: unknown): DetailBlockView[]`.
- Preserve known blocks.
- Accept a plain string as a paragraph and a string array as bullets.
- For an unknown object, render scalar keys as key-value rows; join string arrays with `, `; humanize camelCase/snake_case keys; use `heading` as the section title or `"Details"` when absent.
- Drop empty/invalid entries.
- Keep `isRenderable` if other code/tests use it.

- [ ] **Step 4: Update the component**

In `src/components/DetailBlocks.astro`:

- Accept optional `sectionId?: string` (default `"details-title"`) so multi-cycle pages do not duplicate IDs.
- Use `normalizeDetailBlocks(blocks)` and render only view objects.
- Render heading as H3, paragraph as `<p>`, bullets as `<ul>/<ol>`, key-values as `<dl>`, table inside the existing keyboard-focusable scroll region.
- Title the section "More from the official page".
- Keep the "reported" caption, but remove per-block source links and quote folds to match the page-level trust model.
- Add `data-detail-section="details"` to the section.

- [ ] **Step 5: Style the flexible body**

Add `.detail-more` styles in `src/styles/listing.css`: readable measure, 16px body, key-value rows that stack at 360, table scroll affordance, and no horizontal page overflow.

- [ ] **Step 6: Run the tests**

Run:

```bash
npm run typecheck
npx vitest run tests/unit/detail-blocks.test.ts
npm run build
```

Expected: all pass; build still produces the site.

- [ ] **Step 7: Commit**

```bash
git add src/lib/details.ts src/components/DetailBlocks.astro src/styles/listing.css tests/unit/detail-blocks.test.ts
git commit -m "feat: render flexible scholarship facts readably"
```

---

### Task 4: Reading rail, jump links, cycle sync, and action placement

**Files:**
- Modify: `src/pages/listing/[slug].astro`
- Modify: `src/components/StatusPanel.astro`
- Modify: `src/components/ApplyBar.astro`
- Modify: `src/styles/listing.css`
- Modify: `src/scripts/listing.ts`
- Test: `tests/e2e/listing.spec.ts`

**Interfaces:**
- Consumes: Task 2 section flags/keys and Task 3 `sectionId`.
- Produces:
  - `.detail-layout`, `.detail-main`, `.detail-rail`, `.detail-jump`, `.detail-toc`
  - `[data-summary-deadline]`, `[data-summary-deadline-note]`, `[data-summary-apply]`, `[data-summary-apply-note]`, `[data-summary-status]`
  - cycle tab `data-summary-*` values read by `src/scripts/listing.ts`.

- [ ] **Step 1: Write the failing rail and cycle tests**

Add to `tests/e2e/listing.spec.ts`:

```ts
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

  const rail = await page.locator('.detail-rail').evaluate((el) => getComputedStyle(el).position)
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
  await page.goto('/listing/iba-karachi-nthp/')
  await page.getByRole('tab', { name: '2028' }).click()
  await expect(page.locator('[data-summary-deadline]').first()).toHaveText('01 Feb 2027')

  const noJs = await browser.newContext({ javaScriptEnabled: false })
  const noJsPage = await noJs.newPage()
  await noJsPage.goto('/listing/iba-karachi-nthp/')
  await expect(noJsPage.getByText('15 Dec 2026').first()).toBeVisible()
  await expect(noJsPage.getByText('01 Feb 2027').first()).toBeVisible()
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
```

- [ ] **Step 2: Run them and verify they fail**

Run: `npx playwright test tests/e2e/listing.spec.ts --grep "reading rail|mobile jump|changing cycle|real URL"`

Expected: FAIL — rail, summary data hooks, and mobile jump are missing.

- [ ] **Step 3: Build the rail and jump list**

For each cycle panel:

- Wrap the sheet in `.detail-layout` with `.detail-main` and `.detail-rail`.
- Add a `.detail-jump` native `<details>` before the sheet for phones.
- Add `.detail-toc` inside the rail for desktop.
- Generate both from the same `navSections` array built from rendered sections. Use exact section title IDs for anchors; add `sectionId` to `DetailBlocks`.
- Put `StatusPanel` in the rail and the quiet share/report actions at the end of the sheet.
- Keep the existing ApplyBar after the dossier; do not duplicate Apply inside the rail.
- On phones, source order is main sheet then rail. At 1024px+, use a two-column grid with a 280–320px sticky rail.

- [ ] **Step 4: Add cycle summary sync**

In the page, add data hooks to the top answer values/notes/status. On each cycle tab, add `data-summary-deadline`, `data-summary-deadline-note`, `data-summary-apply`, `data-summary-apply-note`, and `data-summary-status` attributes.

In `src/scripts/listing.ts`, inside `initCycleTabs().select`, copy those values into the page summary. Update the status badge text and its `status-badge--closed`/`status-badge--verified` class. Keep the no-JS markup fully rendered.

- [ ] **Step 5: Style the rail, jump list, status card, and apply bar**

In `src/styles/listing.css`:

- `.detail-layout` one column below 1024px; two columns at 1024px+.
- `.detail-rail` sticky at 1024px+ with `top: 24px`.
- `.detail-jump` visible below 1024px; hidden at 1024px+.
- `.detail-toc` hidden below 1024px; visible in the rail.
- Style `StatusPanel`, tracker fields, share/report actions, and `.apply-bar` with the landing tokens.
- Ensure the sticky bar does not cover the footer.

- [ ] **Step 6: Run the tests**

Run:

```bash
npm run typecheck
npx playwright test tests/e2e/listing.spec.ts
npx playwright test tests/e2e/a11y.spec.ts
```

Expected: all listing tests pass; axe still has no serious violations.

- [ ] **Step 7: Commit**

```bash
git add src/pages/listing/[slug].astro src/components/StatusPanel.astro src/components/ApplyBar.astro src/scripts/listing.ts src/styles/listing.css tests/e2e/listing.spec.ts
git commit -m "feat: add scholarship reading rail and cycle summary sync"
```

---

### Task 5: Design evidence, dark mode, and full verification

**Files:**
- Modify: `tests/e2e/design-review.spec.ts`
- Modify: `tests/e2e/a11y.spec.ts` if needed
- Modify: `src/styles/listing.css` for any review fixes
- Verify: all source/test files

**Interfaces:**
- Consumes: all prior tasks.
- Produces: design screenshots for a sparse and a rich detail page at 360/768/1440, plus final test evidence.

- [ ] **Step 1: Add the sparse/rich design routes**

In `tests/e2e/design-review.spec.ts`, add:

```ts
const detailRoutes = [
  { path: '/listing/knight-hennessy-scholars-stanford/', name: 'listing-sparse' },
  { path: '/listing/daad-epos/', name: 'listing-rich' },
]
```

Capture full-page screenshots and run the 44px target check for each at 360, 768, and 1440. Add the sparse page to the a11y paths if the existing listing scan is not enough.

- [ ] **Step 2: Run the full design and accessibility checks**

Run:

```bash
npm run typecheck
npm test
npm run build
npm run test:e2e
```

Expected: typecheck 0 errors; all Playwright tests pass; unit tests at 432/433 with only the pre-existing Gates Cambridge data failure.

- [ ] **Step 3: Inspect screenshots and fix the top visual issues**

Open the generated `test-results/design-review/listing-sparse-360.png`, `listing-rich-360.png`, `listing-1440.png`, and `listing-1440-dark.png`. Check:

- Summary does not look like the old beige card.
- The answer strip is readable at 360 without three stacked empty boxes.
- Long titles wrap inside the card.
- Empty sections do not leave gaps.
- The rail is not taller than the viewport or covering the Apply bar.
- Dark mode contrast holds.

Fix only issues found; re-run the relevant test.

- [ ] **Step 4: Verify one-primary and no-overflow on the full suite**

Run:

```bash
npx playwright test tests/e2e/design-review.spec.ts tests/e2e/a11y.spec.ts tests/e2e/listing.spec.ts
```

Expected: all pass; no serious axe violations; all 44px checks pass.

- [ ] **Step 5: Commit and push**

```bash
git add -A
git commit -m "feat: redesign scholarship detail page in the home visual language"
git push origin main
```

Report the commit, the live URL once Cloudflare Pages deploys, and the one pre-existing unit-test failure if it remains.

---

## Plan self-review notes

- Spec coverage: shell, summary, source proof, fixed sections, omitted empty sections, flexible body, rail, jump links, cycle sync, states, dark mode, a11y, and screenshots each have a task.
- Type consistency: `buildEligibilityRows`, `summarizeFields`, `hasGuideContent`, and `normalizeDetailBlocks` are defined before later tasks use them.
- Review-focus tests: sparse/empty sections (Task 2), long fields/overflow (Task 2), multi-cycle/no-JS (Task 4), missing deadlines/funding (Task 2 and existing tests), unsafe Apply/one primary (Task 4 and design tests).
- Deliberate boundary: the flexible body is consumed and tested, but the AI pipeline is not changed in this plan; new facts will arrive as `details` blocks in a later pipeline pass.
