# Unverified Local Scholarships Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let a researched scholarship that has no official source publish as a full card, identical to a verified one except for an Unverified badge that explains the risk.

**Architecture:** Add a `verification` field to the Program record (`verified` default, `unverified` for the new tier) and an optional `grades` field for school-level awards. The card and detail page read the flag and render the badge/banner. In the pipeline, the orchestrator's fail-closed branch routes a draft that has a real title/provider/URL but no official source to `publishDraft` with `verification: "unverified"` instead of failing. Verified publishing is untouched.

**Tech Stack:** Astro (static), TypeScript, Zod, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-01-unverified-local-scholarships-design.md`

## Global Constraints

- Do not change how a **verified** program is sourced or gated; the official-source + per-field-pass gate stays exactly as today.
- An unverified program is a full `Program` record in `src/data/programs/`; the flag is the only structural difference.
- Unverified values show **as reported**; a missing value still reads `Not listed` / `Not confirmed`.
- The 61 existing program files must keep parsing with no hand edits (new fields default on load).
- The Sindh-eligibility rule is unchanged: a Punjab-only / Kashmir-only / foreign-own-citizens scholarship never lists.
- WCAG AA; badge disclosure works on keyboard focus, not hover-only; standalone targets ≥ 44px.
- No accounts, no server storage, no trust score.

## Review Focus

- A draft with **no real source URL at all** must still not publish (stays failed/paused), not become an empty unverified card. → Task 5 test.
- An **unverified card must never render the Active/Closed verified badge**; the badge is Unverified regardless of cycle state. → Task 3 test.
- A **verified program stays verified** after the schema change (default backfill), and the "Likely eligible" filter still includes unverified cards. → Task 2 test.
- The **Apply button on an unverified detail page carries the risk framing**, never a bare "Apply". → Task 4 test.
- A **school-grade scholarship (no degree level) parses and stores** without breaking the degree-level programs. → Task 1 test.

---

### Task 1: Schema — verification + grades fields

**Files:**
- Modify: `src/lib/schema.ts:78-126` (ProgramSchema)
- Test: `tests/unit/schema.test.ts`

**Interfaces:**
- Consumes: nothing new.
- Produces: `Program.verification: "verified" | "unverified"` (required after parse, defaults to `"verified"`); `Program.grades: string[]` (defaults to `[]`).

- [ ] **Step 1: Write the failing test**

```ts
test('a program with no verification field parses as verified', () => {
  const p = parseProgram(baseProgram())
  expect(p.verification).toBe('verified')
  expect(p.grades).toEqual([])
})
test('an unverified school-grade program parses', () => {
  const p = parseProgram({ ...baseProgram(), verification: 'unverified', grades: ['Grade 3', 'Grade 5'] })
  expect(p.verification).toBe('unverified')
  expect(p.grades).toEqual(['Grade 3', 'Grade 5'])
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/unit/schema.test.ts`
Expected: FAIL (`verification`/`grades` not on type).

- [ ] **Step 3: Add the fields to `ProgramSchema`**

Add `verification: z.enum(["verified", "unverified"]).default("verified")` and `grades: z.array(z.string()).default([])` before `firstSeen`. `.default()` keeps the 61 files valid.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/unit/schema.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/schema.ts tests/unit/schema.test.ts
git commit -m "feat(schema): program verification flag and school grades"
```

---

### Task 2: Filters carry verification; unverified joins every filter

**Files:**
- Modify: `src/lib/filters.ts:15-30` (ProgramIndexEntry), `:60-113` (toIndexEntry)
- Test: `tests/unit/filters.test.ts`

**Interfaces:**
- Consumes: `Program.verification` (Task 1).
- Produces: `ProgramIndexEntry.verification: "verified" | "unverified"`.

- [ ] **Step 1: Write the failing test**

```ts
test('toIndexEntry carries the verification flag', () => {
  const entry = toIndexEntry({ ...baseProgram(), verification: 'unverified' })
  expect(entry.verification).toBe('unverified')
})
test('an unverified card is not excluded from the eligible filter', () => {
  const list = [toIndexEntry({ ...baseProgram(), verification: 'unverified' })]
  expect(filterEntries(list, { ...defaultFilter(), eligibleOnly: true }).length).toBe(1)
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/unit/filters.test.ts`
Expected: FAIL.

- [ ] **Step 3: Add the field**

Add `verification` to `ProgramIndexEntry` and set `verification: program.verification` in `toIndexEntry`. Do not branch filtering on it — unverified flows through every filter unchanged.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/unit/filters.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/filters.ts tests/unit/filters.test.ts
git commit -m "feat(filters): carry verification; unverified cards pass every filter"
```

---

### Task 3: Card renders the Unverified badge + disclosure

**Files:**
- Modify: `src/components/ListingCard.astro:18-35` (badge logic), `:69-75` (badge markup)
- Test: `tests/e2e/home.spec.ts`

**Interfaces:**
- Consumes: `ProgramIndexEntry.verification` (Task 2).
- Produces: an element with `data-verification="unverified"` and a focusable disclosure on unverified cards.

- [ ] **Step 1: Write the failing test**

```ts
test('an unverified card shows the unverified badge, not Active/Closed', async ({ page }) => {
  await page.goto('/')
  await page.getByLabel(/search/i).fill('unverified-demo')
  const card = page.getByTestId('card-unverified-demo')
  await expect(card.locator('[data-verification="unverified"]')).toBeVisible()
  await expect(card.locator('.status-badge--verified')).toHaveCount(0)
})
```
(Add an `unverified-demo` fixture program in the test data setup.)

- [ ] **Step 2: Run test to verify it fails**

Run: `npx playwright test tests/e2e/home.spec.ts -g "unverified badge"`
Expected: FAIL.

- [ ] **Step 3: Branch the badge**

When `entry.verification === 'unverified'`, set `lifecycleLabel = 'Unverified'`, `lifecycleTone = 'unverified'`, `lifecycleIcon = 'info'`, and add `data-verification="unverified"` to the badge. Add a focusable `<button>`/`<details>` disclosure with the risk copy: "Not from a verified source. Details may be inaccurate or the link may be spam. Confirm with the school before applying or paying anything."

- [ ] **Step 4: Run test to verify it passes**

Run: `npx playwright test tests/e2e/home.spec.ts -g "unverified badge"`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/components/ListingCard.astro tests/e2e/home.spec.ts
git commit -m "feat(ui): unverified badge and risk disclosure on cards"
```

---

### Task 4: Detail page banner + risk-framed Apply

**Files:**
- Modify: `src/pages/listing/[slug].astro:164-175` (badges), Apply render near `:278`
- Test: `tests/e2e/listing.spec.ts`

**Interfaces:**
- Consumes: `program.verification` (Task 1), `canApply` (`src/lib/apply.ts`).
- Produces: a visible unverified banner and an Apply link whose accessible name includes "at your own risk" when unverified.

- [ ] **Step 1: Write the failing test**

```ts
test('an unverified listing shows the banner and a risk-framed apply link', async ({ page }) => {
  await page.goto('/listing/unverified-demo/')
  await expect(page.getByText(/not from a verified source/i).first()).toBeVisible()
  await expect(page.getByRole('link', { name: /apply.*at your own risk/i })).toBeVisible()
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx playwright test tests/e2e/listing.spec.ts -g "risk-framed"`
Expected: FAIL.

- [ ] **Step 3: Render banner + frame Apply**

When `program.verification === 'unverified'`, render a banner with the same risk copy and append " (at your own risk)" to the Apply link text/aria-label. Verified pages are unchanged.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx playwright test tests/e2e/listing.spec.ts -g "risk-framed"`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/pages/listing/[slug].astro tests/e2e/listing.spec.ts
git commit -m "feat(ui): unverified detail banner and risk-framed apply"
```

---

### Task 5: Pipeline routes fail-closed drafts to the unverified tier

**Files:**
- Modify: `scripts/pipeline/orchestrator.ts:599-620` (no-passed-fields branch), `scripts/pipeline/publish.ts:496-525` (base program `verification`)
- Test: `tests/unit/pipeline-orchestrator.test.ts`

**Interfaces:**
- Consumes: `publishDraft` (`scripts/pipeline/publish.ts`), `verification.passedFields` (verifier).
- Produces: a published `Program` with `verification: "unverified"` when the draft has a title/provider/officialUrl but zero passed fields; no publish when there is no source URL.

- [ ] **Step 1: Write the failing test**

```ts
test('a draft with a source but no passed fields publishes as unverified', async () => {
  // scripted agent returns a draft + one source; verifier passes nothing
  const { report } = await runPipeline(deps({ /* verifier passes [] , draft has source */ }))
  expect(report.published.some(p => p.verification === 'unverified')).toBe(true)
})
test('a draft with no source url does not publish', async () => {
  const { report } = await runPipeline(deps({ /* draft sources: [] , verifier passes [] */ }))
  expect(report.published.length).toBe(0)
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/unit/pipeline-orchestrator.test.ts`
Expected: FAIL.

- [ ] **Step 3: Route to unverified**

In the `passedFields.length === 0` branch: if `result.sources` has at least one `https` URL and the draft has a non-empty title/provider, call `publishDraft({ ..., passedFields: [], verification: "unverified" })` and continue the normal publish/commit path; otherwise keep the existing failed outcome. Add `verification` to `PublishDraftInput` and set it on the base program (default `"verified"`).

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/unit/pipeline-orchestrator.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add scripts/pipeline/orchestrator.ts scripts/pipeline/publish.ts tests/unit/pipeline-orchestrator.test.ts
git commit -m "feat(pipeline): route source-backed fail-closed drafts to unverified tier"
```

---

### Task 6: Discovery may add non-official sources only as unverified

**Files:**
- Modify: `scripts/pipeline/discover.ts` (candidate creation where `classifyHost` is non-official)
- Test: `tests/unit/pipeline-discover.test.ts`

**Interfaces:**
- Consumes: `classifyHost` (`scripts/pipeline/host.ts`), `writeDiscoveredSource` (`scripts/pipeline/sources.ts`).
- Produces: a discovered candidate from a non-official host tagged for the unverified tier; official hosts keep the verified path.

- [ ] **Step 1: Write the failing test**

```ts
test('a non-official host candidate is marked unverified', () => {
  const c = makeCandidate({ host: 'smallprivateschool.example' })
  expect(routeCandidate(c).verification).toBe('unverified')
})
test('an official host candidate stays verified', () => {
  const c = makeCandidate({ host: 'gov.pk' })
  expect(routeCandidate(c).verification).toBe('verified')
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/unit/pipeline-discover.test.ts`
Expected: FAIL.

- [ ] **Step 3: Tag non-official candidates**

When `classifyHost(host, officialHosts)` is not official, set the candidate's `verification` to `"unverified"` so Task 5 publishes it to that tier; official hosts are unchanged. The Sindh-eligibility check still runs before a candidate is added.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/unit/pipeline-discover.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add scripts/pipeline/discover.ts tests/unit/pipeline-discover.test.ts
git commit -m "feat(discovery): non-official sources enter only as unverified"
```

---

## Final gate

- [ ] Run `npm run check` (typecheck + unit + eval) — green.
- [ ] Run `npm run build` — 67+ pages, no ZodError.
- [ ] Run `npm run test:e2e` — green, including the new unverified tests.
- [ ] Run `npm run design:shots` — unverified badge visible at 360/768/1440, no overflow.