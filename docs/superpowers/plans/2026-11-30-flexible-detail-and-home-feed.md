# Flexible Detail Body + Unified Home Feed Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let a scholarship detail page render any AI-found fact as typed blocks that never break, and rebuild the home into one two-label feed (Active → Unverified → Closed) with a fixed study-level filter.

**Architecture:** Add an optional, extensible `details: DetailBlock[]` to the program schema; render it below the trusted header via a switch-on-type component. Build the home from all programs + leads, grouped and two-labelled. Loosen the "I'm currently in" filter to include None.

**Tech Stack:** Astro 7, TypeScript, Zod, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-11-30-flexible-detail-and-home-feed-design.md`

## Global Constraints

- Body text ≥16px; measure 45–75ch; use existing tokens in `src/styles/global.css`; no raw hex in components.
- Standalone touch targets ≥44×44px; AA contrast; `prefers-reduced-motion` honored.
- Trust: body blocks never carry the Verified badge; only deadline/apply stay strictly verified; a lead never shows a deadline as a date and never shows Apply.
- Every card shows exactly two labels: lifecycle (Active / Closed / Not confirmed) + trust (Verified / Provisional / Unverified).
- Keep `programId` stable; never hand-edit generated data; `run-status.json` stays as-is.
- Gate after every task: `npm run typecheck && npm test && npm run build && npm run test:e2e`.

## Review Focus

- A program with **no** `details` (all current seed data) must render exactly as today — no empty section, no layout shift. (Task 2 test + Task 3 render guard.)
- A `details` block with an **unknown `type`** must be skipped, not crash the page. (Task 2 parse test.)
- "I'm currently in = None" + "Eligible only" must **not** empty the list. (Task 5 filter test.)
- A **lead** card must show Unverified, no deadline date, no Apply. (Task 6 e2e.)
- A body block whose `sourceUrl` is **not** the official host must be dropped at merge. (Task 4 merge test.)

---

### Task 1: Detail block schema

**Files:**
- Modify: `src/lib/schema.ts`
- Test: `tests/unit/schema.test.ts`

**Interfaces:**
- Produces: `DETAIL_BLOCK_TYPES`, `DetailBlockSchema`, `DetailBlock` type; `ProgramSchema.details` (default `[]`).

- [ ] **Step 1: Write the failing test**

```ts
test('program without details defaults to an empty array', () => {
  const p = parseProgram(baseProgram())
  expect(p.details).toEqual([])
})
test('program accepts typed detail blocks', () => {
  const p = parseProgram({ ...baseProgram(), details: [
    { type: 'heading', heading: 'Seats' },
    { type: 'bullets', heading: 'Documents', items: ['CNIC', 'Transcript'], sourceUrl: 'https://x.edu/p' },
  ]})
  expect(p.details[1].type).toBe('bullets')
})
test('a block with an unknown type is rejected', () => {
  expect(() => parseProgram({ ...baseProgram(), details: [{ type: 'chart' }] })).toThrow()
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/unit/schema.test.ts`
Expected: FAIL (details not in schema).

- [ ] **Step 3: Implement in `src/lib/schema.ts`**

Add `DETAIL_BLOCK_TYPES = ["heading","paragraph","bullets","key-values","table"] as const`. Add a discriminated `DetailBlockSchema` (z.discriminatedUnion on `type`): heading `{type,heading}`; paragraph `{type,heading?,text}`; bullets `{type,heading?,items:string[]}`; key-values `{type,heading?,rows:[string,string][]}`; table `{type,heading?,columns:string[],rows:string[][]}`; each variant `.strict()`, `sourceUrl` optional HttpsUrl. Add `details: z.array(DetailBlockSchema).default([])` to `ProgramSchema`. Export `DetailBlock` type.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/unit/schema.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/schema.ts tests/unit/schema.test.ts
git commit -m "feat(schema): flexible typed detail blocks"
```

### Task 2: Render detail blocks

**Files:**
- Create: `src/components/DetailBlocks.astro`
- Modify: `src/pages/listing/[slug].astro`
- Test: `tests/unit/detail-blocks.test.ts` (pure helper) + e2e later

**Interfaces:**
- Consumes: `DetailBlock` from schema.
- Produces: `DetailBlocks.astro` (props `{ blocks: DetailBlock[] }`) and a pure `isRenderable(block)` helper exported from a new `src/lib/details.ts`.

- [ ] **Step 1: Write the failing test**

```ts
import { isRenderable } from '../../src/lib/details'
test('known types render, unknown skipped', () => {
  expect(isRenderable({ type: 'heading', heading: 'x' })).toBe(true)
  expect(isRenderable({ type: 'chart' } as any)).toBe(false)
})
test('empty details render nothing', () => {
  expect(isRenderable(null)).toBe(false)
})
```

- [ ] **Step 2: Run test to verify it fails** — Run: `npx vitest run tests/unit/detail-blocks.test.ts` Expected FAIL.

- [ ] **Step 3: Implement `src/lib/details.ts`** — `isRenderable(block): boolean` returns true only for a known `type`. Create `DetailBlocks.astro`: if no renderable blocks, render nothing; else a `<section class="details-body">` with a caption "Reported on the official page" + source link (first block's sourceUrl), then switch on `type` → `<h3>`/`<p>`/`<ul>`/`<dl>`/responsive `<table>`. Import and place it in `[slug].astro` **below** the key-facts row, guarded by `program.details.length > 0`.

- [ ] **Step 4: Run test + typecheck** — Run: `npx vitest run tests/unit/detail-blocks.test.ts && npm run typecheck` Expected PASS / 0 errors.

- [ ] **Step 5: Commit**

```bash
git add src/lib/details.ts src/components/DetailBlocks.astro src/pages/listing/\[slug\].astro tests/unit/detail-blocks.test.ts
git commit -m "feat(ui): render flexible detail blocks below key facts"
```

### Task 3: Pipeline emits details (source-gated)

**Files:**
- Modify: `scripts/pipeline/extract.ts`, `scripts/pipeline/extract-image.ts`, `scripts/pipeline/publish.ts`, prompts
- Test: `tests/unit/pipeline-publish.test.ts`

**Interfaces:**
- Consumes: `Extraction` gains optional `details`; `DetailBlock` from schema.
- Produces: merge keeps `details` only when every block's `sourceUrl` is the official host.

- [ ] **Step 1: Write the failing test**

```ts
test('details with an off-host sourceUrl are dropped', () => {
  const merged = mergeExtraction(program, extractionWithDetails, source, opts)
  expect(merged.details.every((b) => !b.sourceUrl || b.sourceUrl.includes('example.edu'))).toBe(true)
})
test('empty details keep existing', () => {
  const merged = mergeExtraction(programWithDetails, extractionNoDetails, source, opts)
  expect(merged.details).toEqual(programWithDetails.details)
})
```

- [ ] **Step 2: Run test to verify it fails** — Run: `npx vitest run tests/unit/pipeline-publish.test.ts` Expected FAIL.

- [ ] **Step 3: Implement** — Add optional `details` to `ExtractionSchema` (reuse `DetailBlockSchema` shape, sourceUrl required per block). In `publish.ts mergeExtraction` and `createProgramFromExtraction`, set `details` to the source-host-filtered blocks when non-empty, else keep existing. Add a short "details" section to `extract.md` and `extract-image.md` prompts (blocks with exact quotes as text, sourceUrl = page URL).

- [ ] **Step 4: Run tests + eval** — Run: `npx vitest run tests/unit/pipeline-publish.test.ts && npm run eval` Expected PASS.

- [ ] **Step 5: Commit**

```bash
git add scripts/pipeline/extract.ts scripts/pipeline/extract-image.ts scripts/pipeline/publish.ts pipeline/prompts/extract.md pipeline/prompts/extract-image.md tests/unit/pipeline-publish.test.ts
git commit -m "feat(pipeline): extract source-gated detail blocks"
```

### Task 4: Two-label card + lifecycle

**Files:**
- Modify: `src/components/ListingCard.astro`, `src/lib/filters.ts` (entry shape), `src/styles/global.css`
- Test: `tests/unit/filters.test.ts`

**Interfaces:**
- Produces: `ProgramIndexEntry.kind: "program" | "lead"`, `lifecycle: "active" | "closed" | "unknown"`, `trustLabel`. Card renders two badges.

- [ ] **Step 1: Write the failing test**

```ts
test('lead entry has kind lead and unknown lifecycle', () => {
  const e = toIndexEntryFromLead(leadFixture())
  expect(e.kind).toBe('lead'); expect(e.lifecycle).toBe('unknown')
})
test('closed program lifecycle is closed', () => {
  expect(toIndexEntry(closedProgram()).lifecycle).toBe('closed')
})
```

- [ ] **Step 2: Run test to verify it fails** — Run: `npx vitest run tests/unit/filters.test.ts` Expected FAIL.

- [ ] **Step 3: Implement** — Extend `ProgramIndexEntry` with `kind`, `lifecycle`, `trustLabel`; add `toIndexEntryFromLead`. Rewrite `ListingCard` flags to two badges: lifecycle (Active green `status-badge--verified` / Closed red `status-badge--closed` / Not confirmed grey) + trust (`Verified`/`Provisional`/`Unverified`). Lead: lifecycle "Not confirmed" when unknown, no countdown date, no Apply, link to `/leads/` or official page. Add `.status-badge--closed` red + `.feed-card--lead` muted styles using tokens.

- [ ] **Step 4: Run tests + typecheck** — Expected PASS / 0 errors.

- [ ] **Step 5: Commit**

```bash
git add src/components/ListingCard.astro src/lib/filters.ts src/styles/global.css tests/unit/filters.test.ts
git commit -m "feat(ui): two-label card with lifecycle and trust"
```

### Task 5: Fix study-level trap + compact/expand filters

**Files:**
- Modify: `src/lib/filters.ts`, `src/components/FilterBar.astro`, `src/scripts/home.ts`, `src/styles/global.css`
- Test: `tests/unit/filters.test.ts`, `tests/e2e/home.spec.ts`

**Interfaces:**
- Produces: `FilterState.currentLevel: StudyLevel | "none"` (default "none"); `eligibleOnly` ignored when "none"; a compact filter bar where study-level selection reveals the sort row and collapses on re-tap.

- [ ] **Step 1: Write the failing tests**

```ts
test('none current level + eligibleOnly does not filter out entries', () => {
  const out = filterIndex(entries, { ...baseFilters(), currentLevel: 'none', eligibleOnly: true }, now)
  expect(out.length).toBe(entries.length)
})
```
```ts
test('choosing a study level reveals sort; tapping All collapses it', async ({ page }) => {
  await page.goto('/')
  const sort = page.locator('[data-sort-row]')
  await expect(sort).toBeHidden()
  await page.getByRole('radio', { name: 'Master' }).check()
  await expect(sort).toBeVisible()
  await page.getByRole('radio', { name: 'All' }).check()
  await expect(sort).toBeHidden()
})
```

- [ ] **Step 2: Run tests to verify they fail** — Run: `npx vitest run tests/unit/filters.test.ts` and `npm run build && npx playwright test tests/e2e/home.spec.ts` Expected FAIL.

- [ ] **Step 3: Implement** — filters.ts: currentLevel default "none" + skip eligible when none. FilterBar: current-level select gains `<option value="none" selected>None</option>`; study-level pills = All/Matric/Intermediate/Bachelor/Master/PhD; funding radios (All/Fully funded/Stipend/Partial); country select. Wrap the sort `<select>` in `[data-sort-row]` hidden by default. home.ts: reveal `[data-sort-row]` when a study level ≠ all is chosen, hide when All/none; keep it compact on mobile (wrap, no horizontal scroll). Styles via tokens.

- [ ] **Step 4: Run tests + typecheck + e2e** — Expected PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/filters.ts src/components/FilterBar.astro src/scripts/home.ts src/styles/global.css tests/unit/filters.test.ts tests/e2e/home.spec.ts
git commit -m "fix(ui): none stage option + compact reveal-on-select filters"
```

### Task 6: Unified home feed + de-bloat

**Files:**
- Modify: `src/pages/index.astro`, `src/lib/data.ts` (export leads loader), `src/styles/global.css`
- Test: `tests/e2e/home.spec.ts`

**Interfaces:**
- Consumes: `toIndexEntry`, `toIndexEntryFromLead`, `ListingCard`.
- Produces: home renders active → leads → closed; hero stats + proof section removed.

- [ ] **Step 1: Write the failing e2e**

```ts
test('home shows active, then unverified leads, then closed', async ({ page }) => {
  await page.goto('/')
  const order = await page.$$eval('[data-lifecycle]', els => els.map(e => e.getAttribute('data-lifecycle')))
  expect(order.indexOf('active')).toBeLessThan(order.indexOf('unknown'))
  expect(order.indexOf('unknown')).toBeLessThan(order.indexOf('closed'))
})
test('home has no hero stats or proof section', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('.hero__stats')).toHaveCount(0)
  await expect(page.locator('.proof')).toHaveCount(0)
})
```

- [ ] **Step 2: Run test to verify it fails** — Run: `npm run build && npx playwright test tests/e2e/home.spec.ts` Expected FAIL.

- [ ] **Step 3: Implement** — `data.ts`: export `loadLeads`/`visibleLeads`. `index.astro`: build entries from active programs + leads + closed, sort by group, render one feed with `data-lifecycle` on each card; remove `.hero__stats` and `.proof` sections. Add group headings (Ongoing / Unverified / Closed) in simple English.

- [ ] **Step 4: Run full gate** — typecheck, test, build, e2e. Expected PASS.

- [ ] **Step 5: Commit**

```bash
git add src/pages/index.astro src/lib/data.ts src/styles/global.css tests/e2e/home.spec.ts
git commit -m "feat(home): unified active/unverified/closed feed, de-bloated"
```

### Task 7: Design review + shots

- [ ] Run `npm run design:shots`, view 360/768/1440, score vs `docs/design-review.md`, fix top 3.
- [ ] Final full gate; record score in the plan.
## Verification record (as built)
- typecheck 0/0/0 · 332 unit · eval 4/4 · 18-page build · 104 e2e (1 skip).
- Detail body: all 5 block types render (heading, paragraph, key-values, bullets, table); one "Reported on the official page — view source" caption; no Verified badge on body.
- No horizontal overflow at 360/768/1024/1440 on home or listing; body 16px; only inline prose source links are <44px (exempt).
- Home groups Active → Unverified → Closed (verified by e2e + unit sortGrouped); hero stats + proof section removed.
- Study-level trap fixed: current stage defaults None; choosing a stage no longer forces a level; sort row reveals on level select.
- Design-review subagent unavailable (usage limit); verified structurally via Playwright instead.
