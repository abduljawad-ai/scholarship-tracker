# Reliability, performance and app feel — implementation plan

Date: 2026-12-04
Branch: `feat/home-filter-panel` (worktree `cycle-status-fix`)
Research: `docs/research/2026-12-04-performance-and-app-feel.md`
Status: approved, not started

## Goal

1. The daily data run succeeds before 07:00 PKT without depending on GitHub's
   unreliable scheduler, and the site publishes once, at the end of the day.
2. The home page is fast and cheap on a low-end Android phone: no skeleton gate,
   no 230 KB of repeated icon markup, no 66 KB JSON island, no lead cards.
3. Navigation feels native: cross-document View Transitions, tap prefetch, and
   an installable PWA manifest — no SPA router, no service worker.

## Non-goals (explicitly deferred)

- Two-repository split (site vs data). Revisit after this plan ships.
- Service worker / offline cache. The manifest alone makes the site installable.
- CSS mask icon sprite, font subsetting, flag sprite, site-wide speculation
  rules, critical-CSS inlining, full SPA rewrite, `@starting-style` skeleton,
  build compression, `astro-icon`.
- Any change to the trust rules, the verifier, or published data.

## Constraints that shape the work

- Reading must work without JavaScript. Nothing here may hide server-rendered
  content behind a script.
- `docs/design-brief.md` §7 bans photography. The owner has explicitly kept the
  hero image. This plan keeps the existing composition and does not extend it;
  the brief owner should record the exception. Do not edit the brief here.
- One saturated primary action per viewport. These tasks add no new CTA.
- Every standalone target stays at least 44×44 px.
- `[CF-Pages-Skip]` must be the **prefix** of the commit subject.
- Never add a `/*` Cache-Control rule to `_headers`; HTML must stay
  `max-age=0` so a deploy is visible immediately.

## Baseline (measured 2026-12-04, before any change)

| Metric | Value |
| --- | --- |
| Home HTML | 526,646 B raw / 30,591 B gzip |
| Cards on home | 107 (86 programs + 21 leads) |
| Inline SVG | 854 elements, 230,613 B (43% of HTML) |
| JSON island | 66,661 B raw / 7,980 B gzip |
| CSS | 21,209 B gzip |
| JS | 27,902 B |
| Hero AVIF | 49 KB |
| Unit tests | 503 passing, 48 files |
| Typecheck | 0 errors |
| Live listings | 86, all showing 4 Dec 2026 |

## Execution protocol

Use `superpowers:executing-plans` inline. For each task:

1. `task-start docs/superpowers/plans/2026-12-04-reliability-performance-app-feel.md N`
2. Write the failing test exactly as given. Run it. Confirm it fails for the
   stated reason, not for a typo.
3. Implement the smallest change that passes.
4. Run the task's test command. Then `npm run typecheck` for any task touching
   TypeScript or Astro.
5. Commit with the message given.
6. `task-done <plan> N <base> -- <task test command>`

Do not batch tasks into one commit. Do not skip the red step.

### Phase gates

After Task 4, 8, 11, and 16 run the full gate:

```bash
npm run typecheck && npm test && npm run build
```

After Task 16 also run:

```bash
npm run test:e2e
npm run design:shots
```

Score the home page against `docs/design-review.md`. Fix the top three issues
before declaring the branch done.

---

## Task 1 — Prefix data commits with `[CF-Pages-Skip]`

**Why:** Cloudflare Pages builds on every push to `main`. The pipeline pushes
many data commits a day. Without the prefix, every push rebuilds the site,
cancels the previous build, and leaves the site mixed. With it, only the 23:30
publish hook (Task 15) or a human code push builds.

**Files**

- `scripts/pipeline/commit.ts`
- `tests/unit/pipeline-commit.test.ts`

**Interface**

```ts
// commit.ts, above createCommitQueue
/** Cloudflare Pages skips a build when the head commit starts with this. */
const PAGES_SKIP = "[CF-Pages-Skip] "
```

Inside `commit(message, paths, pushBranch, forcePush)`, change the git call to:

```ts
run(["commit", "-m", `${PAGES_SKIP}${message}`])
```

Do not change the messages passed by `commitScholarship` or `commitRun`; the
prefix belongs in one place so no future caller can forget it.

**Step 1 — failing test**

Append to `describe('createCommitQueue', ...)` in
`tests/unit/pipeline-commit.test.ts`:

```ts
test('every data commit starts with the Cloudflare Pages skip prefix', async () => {
  const { calls, runner } = recordingRunner()
  const queue = createCommitQueue({
    cwd: '/repo',
    branch: 'main',
    push: false,
    dryRun: false,
    runner,
  })

  await queue.commitScholarship({
    programId: 'a',
    title: 'A',
    researchPath: 'pipeline/research/a.json',
  })
  await queue.commitRun({
    runId: 'r1',
    reportPath: 'pipeline/reports/r1.json',
    statePath: 'pipeline/state.json',
  })

  const messages = calls
    .filter((call) => call[0] === 'commit')
    .map((call) => call[2] ?? '')
  expect(messages).toHaveLength(2)
  for (const message of messages) {
    expect(message.startsWith('[CF-Pages-Skip] ')).toBe(true)
  }
  expect(messages[1]).toContain('data: run r1')
})
```

**Step 2 — run, confirm fail**

```bash
npx vitest run tests/unit/pipeline-commit.test.ts
```

Expected: the new test fails on `startsWith`, existing tests pass.

**Step 3 — implement** the constant and the prefixed commit message.

**Step 4 — run, confirm pass**

```bash
npx vitest run tests/unit/pipeline-commit.test.ts
```

**Commit:** `ci(pipeline): skip the Pages build for data commits`

---

## Task 2 — Immutable caching for hashed assets

**Why:** `dist/_astro/*` filenames carry a content hash. Cloudflare Pages
currently serves them with `max-age=0, must-revalidate`, so every repeat visit
revalidates CSS and JS. One header rule fixes it. HTML must not be cached.

**Files**

- `public/_headers` (new)
- `tests/unit/headers.test.ts` (new)

**File content**

```text
# Hashed build assets never change under the same name.
/_astro/*
  Cache-Control: public, max-age=31536000, immutable
```

Rules:
- Do not add a `/*` rule. Pages already serves HTML with `max-age=0`; a broad
  rule would either cache HTML for a year (stale site) or fight the platform.
- Keep the file to this one rule until a second need is measured.

**Step 1 — failing test**

```ts
import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'

const headers = readFileSync(new URL('../../public/_headers', import.meta.url), 'utf8')

test('hashed Astro assets are cached immutably', () => {
  expect(headers).toMatch(/^\/_astro\/\*$/m)
  expect(headers).toContain('Cache-Control: public, max-age=31536000, immutable')
})

test('no broad rule caches HTML', () => {
  // A "/*" path rule would apply to every HTML document.
  expect(headers).not.toMatch(/^\*?\/\*$/m)
  expect(headers).not.toMatch(/^\s*\/\*\s*$/m)
})
```

**Step 2 — run, confirm fail** (file does not exist).

```bash
npx vitest run tests/unit/headers.test.ts
```

**Step 3 — add `public/_headers`.**

**Step 4 — run, confirm pass.** Then `npm run build` and confirm
`dist/_headers` exists.

**Commit:** `perf(headers): cache hashed build assets for a year`

---

## Task 3 — Delete the first-paint skeleton gate

**Why:** `html.has-js:not(.lp-ready) .lp-feed { display: none }` hides the
server-rendered feed until `home.ts` parses the 66 KB JSON and scans 107 cards.
On a cheap phone that is a blank feed after first paint, and it violates
"reading works without JavaScript" in spirit. The server already sends the
cards; show them immediately.

**Files**

- `src/pages/index.astro`
- `src/scripts/home.ts`
- `src/styles/landing.css`
- `tests/e2e/home.spec.ts`

**Changes**

1. `index.astro`: delete the whole `<div class="lp-skeleton" role="status">…</div>`
   block (the one containing `lp-skeleton__card`), and delete the inline
   `<script is:inline>` safety net that adds `lp-ready` on `load`.
2. `home.ts`: delete `document.documentElement.classList.add('lp-ready')` and
   the comment above it. Keep the rest of `init()` untouched.
3. `landing.css`: delete every rule whose selector contains `lp-skeleton` or
   `lp-ready`, plus the surrounding comment block
   (`First-paint skeleton…`). That includes the base block, the two
   `html.has-js:not(.lp-ready)` grid overrides in the tablet and phone media
   queries, the card min-heights, the shimmer `@keyframes`, and the
   `prefers-reduced-motion` entries that only name skeleton selectors.

**Step 1 — failing test**

Add to `tests/e2e/home.spec.ts`:

```ts
test('the feed is server-rendered and never hidden behind a skeleton', async ({ page }) => {
  await page.goto('/', { waitUntil: 'domcontentloaded' })
  // No skeleton in the document at all.
  await expect(page.locator('.lp-skeleton')).toHaveCount(0)
  // The first card is visible before the load event, without waiting for JS.
  await expect(page.locator('#listing-grid article[data-testid="listing-card"]').first()).toBeVisible()
})
```

**Step 2 — run, confirm fail**

```bash
npx playwright test tests/e2e/home.spec.ts -g "never hidden"
```

Expected: fails on `.lp-skeleton` count (currently 1).

**Step 3 — delete markup, script, and CSS.**

**Step 4 — run, confirm pass.**

```bash
npx playwright test tests/e2e/home.spec.ts -g "never hidden"
```

Then `npm run build` and confirm the home HTML no longer contains `lp-skeleton`.

**Commit:** `perf(home): show the server-rendered feed immediately`

---

## Task 4 — Skip layout work for offscreen cards (REVERTED)

> Reverted in `ed5f157`. The full-page design shot showed the last nine cards
> as empty shells and the reserved height did not match the real card, so the
> scrollbar jumped. At 107 cards the saved layout work is not worth blank
> cards. Do not reapply without measuring real scroll behaviour on a low-end
> phone.

**Why:** 107 cards are laid out and painted even though a phone shows about
three. `content-visibility: auto` lets the browser skip offscreen subtrees
while keeping them in the DOM, findable, and accessible.

**Files**

- `src/styles/landing.css`
- `tests/e2e/home.spec.ts`

**Rule** — add next to the existing `.lp-feed` rules:

```css
/* Offscreen cards skip layout and paint. The intrinsic size reserves the
   scrollbar space so the page does not jump while scrolling. */
.landing-page .lp-feed > .feed-card.lp-card {
  content-visibility: auto;
  contain-intrinsic-size: auto 292px;
}

@media (max-width: 699px) {
  .landing-page .lp-feed > .feed-card.lp-card {
    contain-intrinsic-size: auto 176px;
  }
}
```

Do not apply this to `.feed-group` headings or to the listing page cards.

**Step 1 — failing test**

Add to `tests/e2e/home.spec.ts`:

```ts
test('offscreen cards skip layout work', async ({ page }) => {
  await page.goto('/')
  const card = page.locator('#listing-grid article[data-testid="listing-card"]').nth(30)
  await expect
    .poll(() => card.evaluate((node) => getComputedStyle(node).contentVisibility))
    .toBe('auto')
})
```

**Step 2 — run, confirm fail** (`visible`, the default).

```bash
npx playwright test tests/e2e/home.spec.ts -g "offscreen cards"
```

**Step 3 — add the rule.**

**Step 4 — run, confirm pass.** Manually scroll the home page at 360 px and
confirm the scrollbar does not jump when cards enter the viewport.

**Commit:** `perf(home): skip layout for offscreen cards`

---

## Task 5 — One inline icon sprite instead of 854 SVGs

**Why:** 854 inline `<svg><path>` elements are 230,613 B — 43% of the home
HTML. A single hidden sprite with 27 `<symbol>`s plus `<use>` references keeps
the same rendering, works without JavaScript, and cuts roughly 175 KB.

**Files**

- `src/components/IconSprite.astro` (new)
- `src/components/Icon.astro`
- `src/layouts/BaseLayout.astro`
- `src/lib/icons.ts` (no path changes)
- `tests/e2e/home.spec.ts`

**Interface**

`IconSprite.astro`:

```astro
---
import { ICON_NAMES, ICON_PATHS } from '../lib/icons'
---
<svg class="icon-sprite" aria-hidden="true" focusable="false" width="0" height="0">
  <defs>
    {ICON_NAMES.map((name) => (
      <symbol id={`icon-${name}`} viewBox="0 0 24 24">
        <path d={ICON_PATHS[name]}></path>
      </symbol>
    ))}
  </defs>
</svg>
```

`Icon.astro` keeps its props and accessibility logic, but the body becomes:

```astro
<svg
  class={className}
  width={size}
  height={size}
  viewBox="0 0 24 24"
  fill={filled ? 'currentColor' : 'none'}
  stroke="currentColor"
  stroke-width="1.75"
  stroke-linecap="round"
  stroke-linejoin="round"
  role={label ? 'img' : undefined}
  aria-label={label}
  aria-hidden={label ? undefined : 'true'}
  focusable="false"
>
  <use href={`#icon-${name}`}></use>
</svg>
```

`BaseLayout.astro`: import `IconSprite` and render it as the first child of
`<body>` (before the skip link).

**CSS** — add to `global.css`:

```css
.icon-sprite {
  position: absolute;
  width: 0;
  height: 0;
  overflow: hidden;
}
```

Use absolute positioning, not `display: none`: a few older browsers refuse to
render `<use>` from a `display: none` source.

**Step 1 — failing test**

Add to `tests/e2e/home.spec.ts`:

```ts
test('icons come from one sprite, not repeated inline paths', async ({ page }) => {
  await page.goto('/')
  // The sprite defines every icon exactly once.
  expect(await page.locator('svg.icon-sprite symbol').count()).toBe(27)
  // Cards reference the sprite instead of carrying their own path data.
  expect(await page.locator('article[data-testid="listing-card"] svg use').count()).toBeGreaterThan(100)
  expect(await page.locator('article[data-testid="listing-card"] svg > path').count()).toBe(0)
})
```

**Step 2 — run, confirm fail** (sprite count 0, inline paths > 0).

```bash
npx playwright test tests/e2e/home.spec.ts -g "one sprite"
```

**Step 3 — add the sprite, rewrite `Icon.astro`, mount the sprite, add CSS.**

**Step 4 — run, confirm pass.** Then check the built home HTML size:

```bash
npm run build
wc -c dist/index.html
```

Measured after the change: 482,977 B, down 43,669 B from 526,646 B. The path
data was only ~34 KB; the repeated `<svg>` attributes are the rest, so the win
is smaller than the original 175 KB estimate. Gzip moves by ~0.6 KB because the
old paths compressed almost to nothing. The value is parse and memory cost, not
wire size. Verify the icons still render in light and dark mode with
`npm run design:shots`.

**Commit:** `perf(icons): render one sprite and reference it with use`

---

## Task 6 — Remove leads from the home feed

**Why:** The brief says leads are pointers that live on `/leads/`, are
`noindex`, and stay out of search, archive and tracker. Home currently renders
all 21 of them in the unverified group, which also makes the page 21 cards
heavier and the count wrong.

**Files**

- `src/pages/index.astro`
- `tests/e2e/home.spec.ts`
- `tests/e2e/leads.spec.ts`

**Changes in `index.astro`**

- Remove the `loadLeadsFrom`, `visibleLeads` imports and the
  `toIndexEntryFromLead` import.
- Delete `const leads = …` and `const leadEntries = …`.
- `unverifiedEntries` becomes only
  `programEntries.filter((entry) => feedGroup(entry) === 'unverified')`.
- Keep the unverified group: 3 programs are still unverified and must stay
  visible with their "Unverified" label.

Nothing changes on `/leads/`; it already loads its own data.

**Step 1 — failing tests**

Add to `tests/e2e/home.spec.ts`:

```ts
test('the home feed carries no unconfirmed leads', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('article[data-kind="lead"]')).toHaveCount(0)
  // The unverified programs that do exist are still shown honestly.
  await expect(page.locator('article[data-kind="program"][data-group="unverified"]').first()).toBeVisible()
})
```

Update the hardcoded count at `tests/e2e/home.spec.ts:260`. Replace:

```ts
await expect(page.locator('[data-filter-summary]')).toContainText('107 scholarships')
```

with:

```ts
const full = await total(page)
await expect(page.locator('[data-filter-summary]')).toContainText(`${full} scholarships`)
```

Add to `tests/e2e/leads.spec.ts` (same test file, new test) to prove the leads
did not disappear from the site:

```ts
test('leads still live on their own page', async ({ page }) => {
  await page.goto('/leads/')
  await expect(page.locator('[data-testid="lead-card"]').first()).toBeVisible()
})
```

If `/leads/` does not mark its cards with `data-testid="lead-card"`, use the
existing lead selector in that page instead of inventing one; the point is that
the page still lists leads.

**Step 2 — run, confirm fail**

```bash
npx playwright test tests/e2e/home.spec.ts tests/e2e/leads.spec.ts
```

Expected: the new home test fails with 21 lead cards.

**Step 3 — remove the lead path from home.**

**Step 4 — run, confirm pass.** Also confirm the home total is 86 and the
unverified group shows 3.

**Commit:** `fix(home): keep unconfirmed leads on their own page`

---

## Task 7 — Trim the client JSON island to the fields the client reads

**Why:** The island is 66,661 B (7,980 B gzip). The client only reads 14
fields. `toIndexEntry` also carries `applicantStages`, `lastChecked`,
`sourceCount`, `fundingVerified`, `opens`, `slug` and `sourceUrl`, none of which
the client uses.

**Files**

- `src/lib/filters.ts`
- `src/pages/index.astro`
- `src/scripts/filter-panel.ts`
- `tests/unit/index-size.test.ts`

**Interface**

Add to `src/lib/filters.ts`:

```ts
/**
 * The subset of an index entry the browser actually reads. The island is
 * built from this, so adding a field to ProgramIndexEntry does not silently
 * grow every page.
 */
export const CLIENT_INDEX_FIELDS = [
  "programId",
  "title",
  "provider",
  "country",
  "fundedLevels",
  "nextDeadline",
  "fundingType",
  "fundingScore",
  "status",
  "firstSeen",
  "likelyEligibleFor",
  "kind",
  "verification",
  "cycleStatus",
] as const

export type ClientIndexEntry = Pick<
  ProgramIndexEntry,
  (typeof CLIENT_INDEX_FIELDS)[number]
>

export function toClientIndexEntry(entry: ProgramIndexEntry): ClientIndexEntry {
  return Object.fromEntries(
    CLIENT_INDEX_FIELDS.map((field) => [field, entry[field]]),
  ) as ClientIndexEntry
}
```

Then change the signatures that the client calls to accept `ClientIndexEntry`:

```ts
export function matchesQuery(entry: ClientIndexEntry, query: string): boolean
export function filterIndex(entries: ClientIndexEntry[], filters: FilterState): ClientIndexEntry[]
export function sortIndex(entries: ClientIndexEntry[], sort: IndexSort): ClientIndexEntry[]
export function feedGroup(entry: ClientIndexEntry): FeedGroup
export function sortGrouped(entries: ClientIndexEntry[], sort: IndexSort): ClientIndexEntry[]
```

`toIndexEntry` keeps returning `ProgramIndexEntry`; `toClientIndexEntry` narrows
it. `index.astro` builds the island from `programEntries.map(toClientIndexEntry)`
and still renders the server-side cards from `programEntries`.

`filter-panel.ts`: replace the `ProgramIndexEntry` import with `ClientIndexEntry`
and update the three function signatures that name it.

**Step 1 — failing tests**

Replace the body of `tests/unit/index-size.test.ts` with:

```ts
import { gzipSync } from 'node:zlib'
import { expect, test } from 'vitest'
import {
  CLIENT_INDEX_FIELDS,
  toClientIndexEntry,
  toIndexEntry,
} from '../../src/lib/filters'
import { loadPrograms } from '../../src/lib/data'

test('the client index carries only the fields the browser reads', () => {
  const entry = toClientIndexEntry(toIndexEntry(loadPrograms()[0]!))
  expect(Object.keys(entry).sort()).toEqual([...CLIENT_INDEX_FIELDS].sort())
  expect(entry).not.toHaveProperty('applicantStages')
  expect(entry).not.toHaveProperty('sourceCount')
  expect(entry).not.toHaveProperty('lastChecked')
})

test('2,000-listing client index stays under 60 KB gzipped', () => {
  const base = loadPrograms().map((program) => toClientIndexEntry(toIndexEntry(program)))
  const entries = Array.from({ length: 2000 }, (_, i) => ({
    ...base[i % base.length]!,
    programId: `p-${i}`,
  }))
  expect(gzipSync(Buffer.from(JSON.stringify(entries))).byteLength).toBeLessThan(60 * 1024)
})
```

**Step 2 — run, confirm fail** (`toClientIndexEntry` is not exported).

```bash
npx vitest run tests/unit/index-size.test.ts
```

**Step 3 — implement the type, the picker, and the signature changes.**

**Step 4 — run, confirm pass.**

```bash
npx vitest run tests/unit/index-size.test.ts tests/unit/filters.test.ts
npm run typecheck
```

**Commit:** `perf(home): send only the index fields the browser reads`

---

## Task 8 — Serve the hero through `<Picture>`, last in the queue

**Why:** The hero is 49 KB AVIF today, but it is marked
`fetchpriority="high"`, so it competes with CSS and fonts for the first
connection. It should lose that race. Astro `<Picture>` also gives explicit
dimensions (no layout shift) and generated widths.

**Files**

- `src/assets/hero-desktop.jpg` (moved from `public/brand/hero-desktop.jpg`)
- `public/brand/hero-desktop.avif`, `.webp`, `.jpg` (deleted)
- `src/pages/index.astro`
- `src/styles/landing.css`
- `tests/e2e/home.spec.ts`

**Changes**

1. `git mv public/brand/hero-desktop.jpg src/assets/hero-desktop.jpg` and
   delete the `.avif` and `.webp` copies from `public/`.
2. In `index.astro`:

```astro
---
import { Picture } from 'astro:assets'
import heroDesktop from '../assets/hero-desktop.jpg'
---
```

and replace the `<picture>` block with:

```astro
<Picture
  src={heroDesktop}
  formats={['avif', 'webp']}
  widths={[640, 1280, 2064]}
  sizes="100vw"
  alt=""
  loading="lazy"
  fetchpriority="low"
  decoding="async"
  class="lp-hero-wash__art"
/>
```

3. CSS: keep the existing absolute positioning and masks. Add a palette-tinted
   frame so the reserved space looks intentional before the image arrives:

```css
.landing-page .lp-hero-wash {
  background:
    linear-gradient(180deg, var(--color-accent-soft) 0%, var(--color-surface-alt) 100%);
}

.landing-page .lp-hero-wash__art {
  border-bottom: 1px solid var(--color-border);
}
```

No new hex values. No new font. No new CTA.

**Step 1 — failing test**

Add to `tests/e2e/home.spec.ts`:

```ts
test('the hero loads last and reserves its space', async ({ page }) => {
  await page.goto('/')
  const img = page.locator('.lp-hero-wash img')
  await expect(img).toHaveAttribute('loading', 'lazy')
  await expect(img).toHaveAttribute('fetchpriority', 'low')
  await expect(img).toHaveAttribute('width', /^\d+$/)
  await expect(img).toHaveAttribute('height', /^\d+$/)
  await expect(page.locator('.lp-hero-wash source[type="image/avif"]')).toHaveCount(1)
  await expect(page.locator('img[fetchpriority="high"]')).toHaveCount(0)
})
```

**Step 2 — run, confirm fail** (currently `fetchpriority="high"` and no
`loading` attribute).

```bash
npx playwright test tests/e2e/home.spec.ts -g "hero loads last"
```

**Step 3 — move the asset, use `<Picture>`, add the frame CSS.**

**Step 4 — run, confirm pass.** Then check the generated hero weight:

```bash
npm run build
ls -l dist/_astro/*.avif | head
```

Expected: the largest generated AVIF is under 60 KB. Run `npm run design:shots`
and confirm the hero still sits behind the text and does not shift the layout.

**Commit:** `perf(home): load the hero last and reserve its space`

---

## Task 9 — Native cross-document View Transitions

**Why:** A same-origin link click currently tears down the page and paints the
next one from scratch. The browser's cross-document View Transitions API
cross-fades the two documents with no JavaScript and no router. Progressive:
browsers without support navigate normally.

**Files**

- `src/styles/global.css`
- `tests/e2e/layout.spec.ts`

**CSS** — add near the top of `global.css`:

```css
/* Cross-document transitions where supported. No router, no JS. */
@view-transition {
  navigation: auto;
}

::view-transition-old(root),
::view-transition-new(root) {
  animation-duration: 150ms;
}

@media (prefers-reduced-motion: reduce) {
  @view-transition {
    navigation: none;
  }
}
```

Do not add `view-transition-name` to the header or cards yet. The root
cross-fade is the whole win; named elements add jank risk on cheap phones.

**Step 1 — failing test**

Add to `tests/e2e/layout.spec.ts`:

```ts
test('cross-document view transitions are enabled', async ({ page }) => {
  await page.goto('/')
  const hasRule = await page.evaluate(() =>
    [...document.styleSheets]
      .flatMap((sheet) => {
        try {
          return [...sheet.cssRules]
        } catch {
          return []
        }
      })
      .some((rule) => rule.cssText.includes('@view-transition')),
  )
  expect(hasRule).toBe(true)
})
```

**Step 2 — run, confirm fail.**

```bash
npx playwright test tests/e2e/layout.spec.ts -g "view transitions"
```

**Step 3 — add the CSS.**

**Step 4 — run, confirm pass.** In Chromium, open `/`, click a listing, and
confirm the cross-fade plays; enable "Emulate prefers-reduced-motion" and
confirm it does not.

**Commit:** `feat(nav): enable native cross-document view transitions`

---

## Task 10 — Prefetch the next page on tap

**Why:** On a phone there is no hover, so the default `hover` strategy never
fires. `tap` prefetches on `touchstart`/`mousedown`, giving the next document a
head start while the finger lifts. Astro's prefetch script is small and works
with the native transition from Task 9.

**Files**

- `astro.config.mjs`
- `tests/e2e/layout.spec.ts`

**Change**

```js
export default defineConfig({
  site,
  prefetch: {
    prefetchAll: true,
    defaultStrategy: 'tap',
  },
  // …
})
```

**Step 1 — failing test**

Add to `tests/e2e/layout.spec.ts`:

```ts
test('tapping an internal link prefetches its document', async ({ page }) => {
  await page.goto('/')
  const link = page.locator('a[href="/about/"]').first()
  await link.dispatchEvent('mousedown')
  await expect
    .poll(() => page.locator('link[rel="prefetch"][href*="/about"]').count())
    .toBeGreaterThan(0)
})
```

If Astro injects the prefetch hint as a different element, assert on the
network request instead:

```ts
const request = page.waitForRequest((req) => req.url().includes('/about/'))
await link.dispatchEvent('mousedown')
await request
```

Use whichever proves the prefetch actually happened in this Astro version.

**Step 2 — run, confirm fail** (no prefetch script is injected today).

```bash
npx playwright test tests/e2e/layout.spec.ts -g "prefetches"
```

**Step 3 — add the config.**

**Step 4 — run, confirm pass.** Confirm external links and `/leads/` are not
prefetched unnecessarily (Astro only prefetches same-origin links by default).

**Commit:** `feat(nav): prefetch internal pages on tap`

---

## Task 11 — Installable PWA shell

**Why:** An installable icon and a standalone window make the site feel like an
app without a service worker. No offline cache: stale scholarship data is worse
than no page.

**Files**

- `public/manifest.webmanifest` (new)
- `public/brand/icon-192.png`, `icon-512.png`, `icon-maskable-512.png` (new)
- `src/layouts/BaseLayout.astro`
- `src/styles/global.css`
- `tests/e2e/meta.spec.ts`

**Manifest**

```json
{
  "name": "Scholarship Tracker — verified scholarships for Pakistani students",
  "short_name": "Scholarships",
  "description": "A short, checked list of scholarships for Pakistani students.",
  "start_url": "/",
  "scope": "/",
  "display": "standalone",
  "background_color": "#fbfaf7",
  "theme_color": "#fbfaf7",
  "icons": [
    { "src": "/brand/icon-192.png", "sizes": "192x192", "type": "image/png", "purpose": "any" },
    { "src": "/brand/icon-512.png", "sizes": "512x512", "type": "image/png", "purpose": "any" },
    { "src": "/brand/icon-maskable-512.png", "sizes": "512x512", "type": "image/png", "purpose": "maskable" }
  ]
}
```

Generate the icons once from `public/brand/mortarboard.png` with the installed
`sharp`; commit the PNGs, do not add a build step:

```bash
node -e "
const sharp = require('sharp');
(async () => {
  const src = 'public/brand/mortarboard.png';
  await sharp(src).resize(192, 192).png().toFile('public/brand/icon-192.png');
  await sharp(src).resize(512, 512).png().toFile('public/brand/icon-512.png');
  const mark = await sharp(src).resize(358, 358).png().toBuffer();
  await sharp({ create: { width: 512, height: 512, channels: 4, background: '#ecfdf5' } })
    .composite([{ input: mark, gravity: 'centre' }])
    .png()
    .toFile('public/brand/icon-maskable-512.png');
})();
"
```

Open the three PNGs and confirm the mark is visible and centred; the maskable
icon must keep the mark inside the middle 70% circle.

**`BaseLayout.astro` head**

```astro
<link rel="manifest" href="/manifest.webmanifest" />
<link rel="apple-touch-icon" href="/brand/icon-192.png" />
<meta name="theme-color" content="#fbfaf7" media="(prefers-color-scheme: light)" />
<meta name="theme-color" content="#0f131c" media="(prefers-color-scheme: dark)" />
```

Replace the existing single `<meta name="theme-color">`; do not keep both.

Change the viewport meta to `content="width=device-width, initial-scale=1, viewport-fit=cover"`.

**Safe area** — add to `global.css`:

```css
.site-header__inner,
.site-footer__inner {
  padding-left: max(var(--space-4), env(safe-area-inset-left));
  padding-right: max(var(--space-4), env(safe-area-inset-right));
}
```

Use the class names that actually exist in `Header.astro` and `Footer.astro`;
if the inner wrappers already use padding, add the `max()` to that declaration
instead of a second rule. Do not add top or bottom insets: the site has no
fixed bottom bar.

**Step 1 — failing tests**

Add to `tests/e2e/meta.spec.ts`:

```ts
test('the site is installable', async ({ page, request }) => {
  await page.goto('/')
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute('href', '/manifest.webmanifest')

  const manifest = await request.get('/manifest.webmanifest')
  expect(manifest.status()).toBe(200)
  const body = await manifest.json()
  expect(body.display).toBe('standalone')
  expect(body.start_url).toBe('/')
  expect(body.icons.map((icon: { sizes: string }) => icon.sizes)).toEqual(
    expect.arrayContaining(['192x192', '512x512']),
  )
  expect(body.icons.some((icon: { purpose?: string }) => icon.purpose === 'maskable')).toBe(true)
})

test('manifest icons resolve', async ({ request }) => {
  for (const path of ['/brand/icon-192.png', '/brand/icon-512.png', '/brand/icon-maskable-512.png']) {
    const response = await request.get(path)
    expect(response.status(), path).toBe(200)
    expect(response.headers()['content-type'], path).toContain('image/png')
  }
})
```

**Step 2 — run, confirm fail** (404 on the manifest).

```bash
npx playwright test tests/e2e/meta.spec.ts -g "installable"
```

**Step 3 — add the manifest, icons, head links, and safe-area CSS.**

**Step 4 — run, confirm pass.** Then check the install prompt in Chrome
(Application → Manifest shows no errors) and run `npm run design:shots` to make
sure `viewport-fit=cover` did not change the 360 px layout.

**Commit:** `feat(pwa): make the site installable`

---

## Task 12 — Advance freshness whenever the run published anything

**Why:** `run.ts` only updates `src/data/run-status.json` when the run is
`complete`, has zero failures, and published something. Today's run published
23 programs and still failed 9 deterministic seeds, so freshness never moved
and the banner kept warning about stale data. A run that published at least one
program did real work and must advance the date.

**Files**

- `scripts/pipeline/run.ts`
- `tests/unit/pipeline-run.test.ts` (new)

**Change**

```ts
const didWork = result.summary.published.length > 0
if (options.allowLive && !options.dryRun && didWork) {
  setRunStatusLive(options.config.runStatusPath, options.now)
}
```

Remove the now-unused `clean` variable and its comment. Keep `writeReport`
unchanged.

**Step 1 — failing test**

Create `tests/unit/pipeline-run.test.ts`:

```ts
import { beforeEach, describe, expect, test, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  setRunStatusLive: vi.fn(),
  writeReport: vi.fn(),
  runOrchestrator: vi.fn(),
}))

vi.mock('../../scripts/pipeline/publish', () => ({ setRunStatusLive: mocks.setRunStatusLive }))
vi.mock('../../scripts/pipeline/report', () => ({ writeReport: mocks.writeReport }))
vi.mock('../../scripts/pipeline/orchestrator', () => ({ runPipeline: mocks.runOrchestrator }))

const { runPipeline } = await import('../../scripts/pipeline/run')

function result(published: string[], failed: string[]) {
  return {
    summary: { status: failed.length > 0 && published.length === 0 ? 'failed' : 'complete', published, failed },
    report: { published, failed },
  }
}

const options = { allowLive: true, dryRun: false, config: { runStatusPath: '/tmp/run-status.json' }, now: new Date('2026-12-04T00:00:00Z') } as never

describe('runPipeline freshness', () => {
  beforeEach(() => {
    mocks.setRunStatusLive.mockReset()
    mocks.runOrchestrator.mockReset()
  })

  test('advances after a run that published despite failures', async () => {
    mocks.runOrchestrator.mockResolvedValue(result(['a'], ['b', 'c']))
    await runPipeline(options)
    expect(mocks.setRunStatusLive).toHaveBeenCalledOnce()
  })

  test('does not advance when nothing was published', async () => {
    mocks.runOrchestrator.mockResolvedValue(result([], ['b']))
    await runPipeline(options)
    expect(mocks.setRunStatusLive).not.toHaveBeenCalled()
  })

  test('never advances in a dry run', async () => {
    mocks.runOrchestrator.mockResolvedValue(result(['a'], []))
    await runPipeline({ ...(options as object), dryRun: true } as never)
    expect(mocks.setRunStatusLive).not.toHaveBeenCalled()
  })
})
```

**Step 2 — run, confirm fail** (first test: not called).

```bash
npx vitest run tests/unit/pipeline-run.test.ts
```

**Step 3 — change the condition.**

**Step 4 — run, confirm pass.** Then `npm run typecheck`.

**Commit:** `fix(pipeline): advance freshness when the run publishes anything`

---

## Task 13 — Treat a null draft title as an empty draft

**Why:** Today's run crashed twice with
`Cannot read properties of null (reading 'trim')`. A model returning
`"title": null` must become a normal `empty draft` failure, not an exception
that kills the session and hides the real cause.

**Files**

- `scripts/pipeline/single-pass.ts`
- `scripts/pipeline/agent/session.ts`
- `scripts/pipeline/agent/prompt.ts`
- `scripts/pipeline/orchestrator.ts`
- `tests/unit/pipeline-single-pass.test.ts`
- `tests/unit/pipeline-agent.test.ts`

**Change**

Find every `draft.title.trim()` in both files and replace with:

```ts
(draft.title ?? "").trim()
```

Do not change the surrounding logic: a null title is empty, and empty still
means `empty draft`.

Two things found while making the test red:

- `DraftSchema.title` was `z.string()`, so a null title was rejected by
  `parseAgentTurn` before either guard ran (the single-pass retry swallowed the
  schema error as an "unparsed" warning). Make it `.nullable()` so the explicit
  empty-draft check is the thing that rejects it, matching the schema comment.
- The production crash was most likely `orchestrator.ts:659`, where
  `applyVerifierFixes` can set `title` or `provider` to null before
  `draft0.title.trim()`. Guard both identity fields there too.

**Step 1 — failing tests**

In `tests/unit/pipeline-single-pass.test.ts`, add:

```ts
test('a null draft title fails as an empty draft instead of throwing', async () => {
  const outcome = await runSinglePass({
    ...deps(),
    complete: scripted({ draft: { ...DRAFT, title: null } }).complete,
  } as never)

  expect(outcome.result.status).toBe('failed')
  expect(outcome.result.error).toBe('empty draft')
  // The check sits inside the extract retry's try/catch, so a TypeError would
  // only show as an "unparsed" warning. Assert it is not that.
  expect(outcome.result.warnings.join(' ')).not.toContain('unparsed')
})
```

Use the file's existing `scripted`/`deps` helpers and draft shape; if the helper
does not accept a `draft` override, extend it there rather than duplicating the
request setup.

In `tests/unit/pipeline-agent.test.ts`, next to "refuses to finish with an empty
draft", add:

```ts
test('a null draft title is refused, not thrown', async () => {
  const result = await runResearchSession({
    ...deps(),
    complete: scripted([
      {
        notes: 'read the page',
        next: { action: 'fetch', url: SEED.officialUrl, from: 'https://www.chevening.org/' },
      },
      { notes: '', next: { action: 'finish' }, draft: { ...DRAFT, title: null }, support: [] },
    ]),
    fetchPage: async () => PAGE,
  } as never)

  expect(result.status).toBe('failed')
  expect(result.error).toBe('empty draft')
})
```

**Step 2 — run, confirm fail** with the `trim` TypeError.

```bash
npx vitest run tests/unit/pipeline-single-pass.test.ts tests/unit/pipeline-agent.test.ts
```

**Step 3 — guard both call sites.**

**Step 4 — run, confirm pass.**

**Commit:** `fix(pipeline): treat a null draft title as empty`

---

## Task 14 — Classify "no page read" as blocked, not failed

**Why:** 36 of today's failures were `no page read`: the provider's site was
unreachable or the fetch was refused. That is not a model failure and it is not
actionable — the next run may succeed. Counting it as `failed` makes the run
red, hides real failures, and makes the exit code lie.

**Files**

- `scripts/pipeline/agent/types.ts`
- `scripts/pipeline/single-pass.ts`
- `scripts/pipeline/orchestrator.ts`
- `scripts/pipeline/report.ts`
- `scripts/pipeline/types.ts`
- `tests/unit/pipeline-single-pass.test.ts`
- `tests/unit/pipeline-orchestrator.test.ts`
- `tests/unit/pipeline-report.test.ts` (create if absent)

**Type changes**

```ts
// agent/types.ts
export interface ResearchResult {
  status: "finished" | "budget" | "blocked" | "failed"
  // …
}
```

Add `"blocked"` to the session status unions in `orchestrator.ts` (the
`SessionOutcome` status) and in `types.ts` (`RunReport["sessions"][number]
["status"]`). The durable `SessionCheckpoint` status and the Zod enum in
`state.ts` also carry it, and `pruneState` treats a blocked session as finished.
TypeScript will point at every switch that must handle it.

**Behaviour**

- `single-pass.ts`: `fail("blocked", "no page read")` and
  `fail("blocked", "no official candidate page")`.
- `orchestrator.ts`: when the research result status is `blocked`, set the
  session status to `"blocked"` and push it to a `blocked` list, not `failed`.
  Add `blocked: string[]` to `RunReport` next to `failed`, and fill it in the
  report. Do not retry a blocked session within the same run: the second
  attempt would hit the same unreachable host and spend budget. Keep the
  existing retry for `failed`.
- `report.ts`: add `- Blocked (no page read): ${report.blocked.length}` after
  the `Failed` line.
- Do not change `RunStatus`; a run with only blocked sessions and no publishes
  is still `failed` because nothing was published, which is correct for the
  exit code.

**Step 1 — failing tests**

In `pipeline-single-pass.test.ts`, change the existing test
`'fails the seed when no official page can be read'` to expect `blocked`:

```ts
expect(outcome.result.status).toBe('blocked')
expect(outcome.result.error).toBe('no page read')
```

In `pipeline-orchestrator.test.ts`, add a test using the existing scripted
agent that returns no page. Assert:

```ts
expect(result.summary.failed).toEqual([])
expect(result.report.blocked).toHaveLength(1)
```

In `pipeline-report.test.ts`, add:

```ts
test('the summary separates blocked sessions from failures', () => {
  const summary = renderSummary({ ...baseReport, failed: [], blocked: ['a'] } as never)
  expect(summary).toContain('Blocked (no page read): 1')
})
```

**Step 2 — run, confirm fail** (type error: `blocked` is not a status).

```bash
npx vitest run tests/unit/pipeline-single-pass.test.ts tests/unit/pipeline-orchestrator.test.ts tests/unit/pipeline-report.test.ts
```

**Step 3 — implement the status, the lists, and the report line.**

**Step 4 — run, confirm pass.** Then `npm run typecheck` and fix every
non-exhaustive switch the compiler reports.

**Commit:** `fix(pipeline): report unreadable sources as blocked, not failed`

---

## Task 15 — Reliable cron: a Worker that dispatches the workflow and calls the publish hook

**Why:** GitHub's scheduler drops or delays runs, worst between 00:00–06:59
UTC. A Cloudflare Worker cron is precise and free. It does two jobs:

- `17 22 * * *` UTC (03:17 PKT): dispatch `pipeline.yml`.
- `30 18 * * *` UTC (23:30 PKT): call the Cloudflare Deploy Hook so the day's
  data is published once, at the end of the day.

**Files**

- `worker/src/index.ts` (new)
- `worker/wrangler.toml` (new)
- `worker/README.md` (new, short)
- `.github/workflows/pipeline.yml`
- `tests/unit/worker-cron.test.ts` (new)
- `tsconfig.json` (include `worker/**/*`)

**Worker**

```ts
export interface Env {
  GITHUB_TOKEN: string
  GITHUB_REPO: string
  DEPLOY_HOOK_URL: string
}

export const DATA_CRON = '17 22 * * *'
export const PUBLISH_CRON = '30 18 * * *'

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>

export async function runCron(cron: string, env: Env, fetchImpl: FetchLike = fetch): Promise<void> {
  if (cron === DATA_CRON) {
    const response = await fetchImpl(
      `https://api.github.com/repos/${env.GITHUB_REPO}/actions/workflows/pipeline.yml/dispatches`,
      {
        method: 'POST',
        headers: {
          authorization: `Bearer ${env.GITHUB_TOKEN}`,
          accept: 'application/vnd.github+json',
          'content-type': 'application/json',
          'user-agent': 'scholarship-tracker-cron',
          'x-github-api-version': '2022-11-28',
        },
        body: JSON.stringify({ ref: 'main' }),
      },
    )
    if (!response.ok) throw new Error(`workflow dispatch failed: ${response.status}`)
    return
  }

  if (cron === PUBLISH_CRON) {
    const response = await fetchImpl(env.DEPLOY_HOOK_URL, { method: 'POST' })
    if (!response.ok) throw new Error(`deploy hook failed: ${response.status}`)
    return
  }

  throw new Error(`unexpected cron: ${cron}`)
}

export default {
  async scheduled(event: { cron: string }, env: Env): Promise<void> {
    await runCron(event.cron, env)
  },
}
```

`worker/wrangler.toml`:

```toml
name = "scholarship-cron"
main = "src/index.ts"
compatibility_date = "2026-12-01"

[triggers]
crons = ["17 22 * * *", "30 18 * * *"]
```

Secrets (owner action, never committed): `GITHUB_TOKEN` (fine-grained, Actions:
write on this repo only), `GITHUB_REPO` (`owner/repo`), `DEPLOY_HOOK_URL`.

**Workflow change** — the guard currently runs only for `schedule`. A Worker
dispatch is a `workflow_dispatch`, so it would bypass the guard and run a
second full pipeline after the scheduled one. Change:

```yaml
      - name: Skip when today's run already succeeded
        id: guard
        if: github.event_name == 'schedule' || (github.event_name == 'workflow_dispatch' && inputs.force != 'true')
```

and add the input:

```yaml
      force:
        description: 'Run even if today already succeeded'
        type: boolean
        default: false
```

Also change the run step's condition, which currently short-circuits every
`workflow_dispatch` past the guard:

```yaml
      - name: Research, verify, and commit each scholarship
        if: steps.guard.outputs.skip != '1'
```

With `force: true` the guard step is skipped, its output is empty, and the run
proceeds. Keep the existing `concurrency: group: data-pipeline,
cancel-in-progress: false` so a dispatch and a scheduled run never overlap.

**Step 1 — failing test**

Create `tests/unit/worker-cron.test.ts`:

```ts
import { describe, expect, test, vi } from 'vitest'
import { DATA_CRON, PUBLISH_CRON, runCron } from '../../worker/src/index'

const env = {
  GITHUB_TOKEN: 'token',
  GITHUB_REPO: 'owner/repo',
  DEPLOY_HOOK_URL: 'https://api.cloudflare.com/client/v4/pages/webhooks/deploy_hooks/abc',
}

function recorder(ok = true) {
  const calls: Array<{ url: string; init?: RequestInit }> = []
  return {
    calls,
    fetchImpl: async (url: string, init?: RequestInit) => {
      calls.push({ url, init })
      return new Response(null, { status: ok ? 204 : 500 })
    },
  }
}

describe('runCron', () => {
  test('dispatches the pipeline workflow at the data slot', async () => {
    const { calls, fetchImpl } = recorder()
    await runCron(DATA_CRON, env, fetchImpl)
    expect(calls).toHaveLength(1)
    expect(calls[0]!.url).toBe(
      'https://api.github.com/repos/owner/repo/actions/workflows/pipeline.yml/dispatches',
    )
    expect(calls[0]!.init?.method).toBe('POST')
    expect((calls[0]!.init?.headers as Record<string, string>).authorization).toBe('Bearer token')
    expect(JSON.parse(String(calls[0]!.init?.body))).toEqual({ ref: 'main' })
  })

  test('calls the deploy hook at the publish slot', async () => {
    const { calls, fetchImpl } = recorder()
    await runCron(PUBLISH_CRON, env, fetchImpl)
    expect(calls).toHaveLength(1)
    expect(calls[0]!.url).toBe(env.DEPLOY_HOOK_URL)
    expect(calls[0]!.init?.method).toBe('POST')
  })

  test('throws when the dispatch is rejected', async () => {
    const { fetchImpl } = recorder(false)
    await expect(runCron(DATA_CRON, env, fetchImpl)).rejects.toThrow('dispatch failed: 500')
  })

  test('refuses an unknown cron', async () => {
    const { fetchImpl } = recorder()
    await expect(runCron('0 0 * * *', env, fetchImpl)).rejects.toThrow('unexpected cron')
  })
})
```

Add `"worker/**/*"` to `tsconfig.json`'s `include` so `astro check` covers the
Worker.

**Step 2 — run, confirm fail** (module not found).

```bash
npx vitest run tests/unit/worker-cron.test.ts
```

**Step 3 — add the Worker, config, workflow guard input.**

**Step 4 — run, confirm pass.** Then `npm run typecheck`.

**Step 5 — owner action, blocked without Cloudflare auth**

```bash
cd worker && npx wrangler login && npx wrangler secret put GITHUB_TOKEN
npx wrangler secret put GITHUB_REPO && npx wrangler secret put DEPLOY_HOOK_URL
npx wrangler deploy
```

Then in the Cloudflare dashboard: create a Deploy Hook for the `main` branch of
`scholarships-pk`, copy its URL into `DEPLOY_HOOK_URL`, and pause the duplicate
`scholarship-tracker` project. Verify with `npx wrangler deployments list` and
the Worker's cron log after 03:17 PKT.

**Commit:** `ci(cron): dispatch the pipeline and publish from a Worker`

---

## Task 16 — Document the daily timeline and the owner actions

**Why:** The system now has three clocks and two secrets. The runbook must say
which one does what, so a future operator does not "fix" a skipped build or
paste a hook URL into a commit.

**Files**

- `docs/runbook.md`

**Add a section** after "One-time Cloudflare Pages setup":

```markdown
## Daily timeline (Asia/Karachi)

| Time | Actor | Action |
| --- | --- | --- |
| 03:17 | Worker cron | Dispatch `pipeline.yml` via the GitHub API |
| 03:17–06:45 | GitHub schedule | Backup slots; the guard makes every slot after a success a no-op |
| all day | Pipeline | Commits data with `[CF-Pages-Skip]`, so no site build runs |
| 23:30 | Worker cron | Call the Deploy Hook; the site builds once with the day's final data |

The site is therefore fresh before 07:00 the next morning without building on
every data commit.

### Secrets and hooks

- `GITHUB_TOKEN` (Worker secret): fine-grained token, Actions write on this
  repository only.
- `GITHUB_REPO` (Worker secret): `owner/repo`.
- `DEPLOY_HOOK_URL` (Worker secret): the Cloudflare Deploy Hook. Anyone with
  this URL can trigger a build; treat it as a secret and never commit it.
- `[CF-Pages-Skip]` must be the **prefix** of the commit subject. It is
  case-insensitive but not position-independent.

### Pausing the duplicate project

`scholarship-tracker` builds the same repository. Pause it in
**Workers & Pages → scholarship-tracker → Settings → Builds** so each push does
not trigger two builds. Keep it paused for a week before deleting it.
```

**Step 1 — failing check**

Add a docs assertion to `tests/unit/headers.test.ts` (same file, so the task
has a runnable check):

```ts
test('the runbook documents both cron slots', () => {
  const runbook = readFileSync(new URL('../../docs/runbook.md', import.meta.url), 'utf8')
  expect(runbook).toContain('17 22 * * *')
  expect(runbook).toContain('30 18 * * *')
  expect(runbook).toContain('[CF-Pages-Skip]')
})
```

**Step 2 — run, confirm fail.**

```bash
npx vitest run tests/unit/headers.test.ts
```

**Step 3 — write the runbook section.**

**Step 4 — run, confirm pass.**

**Commit:** `docs(runbook): document the daily timeline and cron secrets`

---

## Phase gates

After Task 4:

```bash
npm run typecheck && npm test && npm run build
```

After Task 8:

```bash
npm run typecheck && npm test && npm run build
```

After Task 11:

```bash
npm run typecheck && npm test && npm run build
```

After Task 16:

```bash
npm run typecheck && npm test && npm run build && npm run test:e2e
npm run design:shots
```

Then:

- Score `/` against `docs/design-review.md` at 360, 768, 1024, 1440.
- Confirm the home HTML is about 400 KB raw and under 27 KB gzip. Final measured:
  400,583 B raw (391 KiB; 0.6 kB over the decimal target, the PWA head tags
  added ~0.9 kB after Task 7) and 24,504 B gzip. The wire size stayed under
  budget, so no further markup surgery.
- Confirm the home feed shows 86 cards, 0 leads, 3 unverified.
- Confirm no `fetchpriority="high"` remains.
- Confirm `dist/_headers` exists and HTML responses still say `max-age=0`.
- Confirm the freshness banner is hidden after the next successful live run.

## Owner actions that need Cloudflare authentication

These are blocked until `wrangler login` or `CLOUDFLARE_API_TOKEN` exists:

1. Deploy `worker/` and set its three secrets.
2. Create the Deploy Hook for `scholarships-pk` (`main`).
3. Pause the duplicate `scholarship-tracker` project.
4. Run one manual `workflow_dispatch` and confirm the guard skips a second run
   on the same Asia/Karachi day.

## Rollback

- Site changes: revert the merge commit; the site is static, so the previous
  deployment is still addressable in Cloudflare Pages.
- Worker: `npx wrangler rollback` or delete the Worker; the GitHub schedule
  remains as the fallback trigger.
- `[CF-Pages-Skip]`: remove the constant in `commit.ts`. Builds resume on every
  data push immediately.
- `_headers`: delete `public/_headers`; Pages falls back to its defaults.
