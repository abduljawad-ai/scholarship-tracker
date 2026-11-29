# UI Migration — Compact Verified Feed and Extensible Details

> **Superseded on 2026-11-29.** The operator chose the Stitch design itself
> rather than the warm-paper direction this plan assumed. Use
> `2026-11-29-civic-scholar-ui.md` instead. The details-layer contract below is
> still a valid reference for a future pipeline change; the UI tasks are not.

> **For agentic workers:** This plan is executed natively by the primary agent.
> `AGENTS.md` §12 forbids coding subagents. Steps use checkbox (`- [ ]`) syntax
> for tracking. Do not start Task 4 until the design-language assumption below
> is confirmed by the operator.

**Goal:** Replace the public site's visual layer with the compact Stitch-inspired
feed while keeping the approved warm-paper, deep-emerald, editorial design
language, and add a cycle-level `details` layer that renders new kinds of facts
safely without changing the fixed home card slots.

**Architecture:** Keep the static Astro site, the data model, the client
filters, and the local-storage tracker. Add an optional `details` array to each
cycle. A pure `src/lib/details.ts` module groups details and classifies them into
a small generic value vocabulary. `DetailValue.astro` renders that vocabulary;
`DetailList.astro` renders grouped rows with a verification label and the
evidence quote. Home cards keep only the fixed core slots. Detail pages render
core sections first, then the extra facts under named groups, with a generic
"Additional details" fallback. No new runtime dependency, no icon font, no
images.

**Tech Stack:** Astro 7, TypeScript, Zod 4, vanilla CSS with the existing
tokens, Vitest, Playwright.

**Spec:** `docs/design-brief.md`, `AGENTS.md`, `docs/design-review.md`, and the
details contract in this plan.

---

## Design read

Reading this as: a calm public-service register for Sindh students, now with
the compact rhythm of a mobile feed and the depth of a dossier when a student
opens one opportunity.

- **Variance 4 / Motion 1 / Density 6.** The feed is deliberately regular; the
  masthead and the dossier carry the asymmetry. Motion is limited to state
  feedback.
- **Palette and type are fixed by the brief.** Warm paper `--color-bg`, white
  surface `--color-surface`, deep emerald `--color-accent`, Source Serif 4
  headings, Inter body, mono labels. Stitch contributes layout and rhythm only.
- **Signature:** the verification stamp plus the deadline pill; on the detail
  page, the detail row with its own source quote. They encode the trust model
  instead of decorating it.
- **No photography and no decorative icons.** Functional inline SVG marks only:
  calendar, document, wallet, check, pin, source, arrow. No Material Symbols,
  no emoji.
- **One primary action per viewport.** Home: the search band's "Find support"
  entry point. Listing: Apply, only when `canApply(cycle)` is true. Archive:
  browse current opportunities. Tracker: browse when empty, export when
  populated. About: browse. 404: browse.

## What we take from Stitch, what we reject

**Take:** the compact single-column feed rhythm; the status pill, provider,
title and deadline pill on one card; level, funding and country chips; the
detail page's card stack; the sticky apply bar; the document checklist; the
source/audit block at the end.

**Reject:** Inter-only headings; the cool `#f9f9ff` surfaces; the gradient
hero; "As-salam-o-alaikum", "Live Feed", "Real-time Sync" and "zero
misinformed"; the fake 142-program count and the `PKR 4,400/mo` vs
`€1,400/mo` mismatch; notification and profile icons; the bottom navigation;
Material Symbols; truncated titles; the invented "Sindh & Pakistan Applicant
Insights" and "Civic Audit Record" sections; every invented deadline and
currency value.

## Details contract (the part the pipeline will fill later)

`details` lives on a **cycle**, not on the program, because seats, remaining
seats, eligible districts, documents and deadlines change with each intake. A
program-level fact can be repeated in each cycle with its own evidence.

```json
{
  "key": "seats.remaining",
  "label": "Seats remaining",
  "value": 120,
  "valueType": "number",
  "unit": "seats",
  "verification": "verified",
  "evidence": {
    "quote": "120 seats remain open for the current intake.",
    "sourceUrl": "https://example.gov.pk/youth-card"
  }
}
```

`valueType` is a closed vocabulary of generic shapes, not a closed list of
facts. A new fact is never rejected because its name is new; it is represented
by one of these shapes. If the pipeline cannot decide, it uses `text`.

| Value type | JSON value | Renderer |
| --- | --- | --- |
| `text` | string | paragraph; over 280 characters becomes a "Read full note" disclosure |
| `number` | number + optional `unit` | tabular number, e.g. `120 seats` |
| `money` | number + `currency` + optional `unit` | `formatMoney`, e.g. `€1,400 per month` |
| `date` | `YYYY-MM-DD` | a real `<time>` only when `verification` is `verified`; otherwise "Not confirmed" |
| `boolean` | boolean | "Yes" or "No" with the label, never colour alone |
| `list` | array of strings | chips, a list, or a checklist |

Grouping is by the first segment of `key`:

| Prefix | Group heading | Special renderer |
| --- | --- | --- |
| `seats.` | Seats and quota | number |
| `location.` | Eligible districts | chips |
| `eligibility.` | Eligibility details | list/text |
| `funding.` | Funding details | money/text |
| `documents.` | Documents | checklist |
| `contact.` | Contact | text |
| `timeline.` | Timeline details | date/text |
| anything else | Additional details | by `valueType` |

Every detail carries its own `evidence.quote` and `evidence.sourceUrl`. The
schema rejects a detail without evidence. A date detail that is `provisional`
or `unverified` never renders a date and never emits a `<time>` element.

## Global constraints

- Use only the tokens in `src/styles/global.css`. No raw hex values in
  components. Add a token if a new colour or shadow is genuinely needed.
- Source Serif 4 headings, Inter body, mono labels. No new font.
- Body text 16px minimum. Measure 45–75ch. Body leading 1.5–1.7.
- Standalone targets at least 44×44px; inline prose links are exempt.
- One saturated primary action per viewport. Apply only when
  `canApply(cycle)` is true.
- Never render a provisional or unverified deadline as a date. Keep
  "Not confirmed" and "Check official page" visible.
- Keep every existing `data-testid`, accessible label, the skip link, the
  freshness banner, the theme toggle, and the demo text.
- Keep `programId` and `cycleId` stable. Do not change the tracker storage
  shape or its `programId` + `cycleId` key.
- Do not edit `src/data/programs/*.json`. The pipeline owns published data.
  The details renderer is tested with synthetic objects and with the existing
  seed pages that have no details.
- Mobile-first. Verify at 360×800, 768×1024, 1024×768 and 1440×900. No
  horizontal overflow.
- Reading works without JavaScript. Filters and the tracker enhance.
- Respect `prefers-reduced-motion`; style scrollbars in the site palette.
- No new runtime dependency, no webfont, no image, no icon font.
- The detail renderer's trust branches are tested with Astro's container API,
  which ships with Astro. Wrap `vitest.config.ts` in `getViteConfig` so
  `npm test` can render `.astro` components; this was verified against the
  existing 226 unit tests with no regressions.
- Run `npm run typecheck`, `npm test`, `npm run build`, `npm run test:e2e`
  and `npm run design:shots` after each slice. Score at least 90 with zero
  automatic fails before presenting the slice as done.
- **Design-language assumption:** the approved brief wins. Stitch contributes
  layout and rhythm only. If the operator wants Stitch's Civic Scholar
  palette and Inter-only type instead, stop before Task 4 and rewrite
  `docs/design-brief.md` first.

## Review focus

These are the inputs and failure modes most likely to bite a real student.
Each one gets a test in the task that owns the code.

1. A cycle with no `details` renders no empty "More details" section and no
   broken grid. (`tests/e2e/listing.spec.ts`)
2. A detail with `valueType: "date"` and `verification: "provisional"` never
   emits a date string or a `<time>` element. (`tests/unit/detail-render.test.ts`)
3. A detail with an unknown key prefix lands in "Additional details" with its
   label, value, verification badge and source link. (`tests/unit/details.test.ts`
   and `tests/unit/detail-render.test.ts`)
4. A 120-character title wraps fully inside a home card at 360px with no
   truncation and no horizontal overflow. (`tests/e2e/home.spec.ts` and
   `tests/e2e/design-review.spec.ts`)
5. A cycle with a verified Apply URL and a tracker Save control still exposes
   at most one saturated primary action per viewport. A closed cycle exposes
   none and explains why in the apply bar. (`tests/e2e/design-review.spec.ts`
   and `tests/e2e/listing.spec.ts`)

## File structure

**Create**
- `src/lib/details.ts` — grouping, classification, value text, anchor ids.
- `src/lib/icons.ts` — the `IconName` union shared by `Icon` and `SectionCard`.
- `src/components/DetailValue.astro` — one value, one renderer branch.
- `src/components/DetailList.astro` — grouped rows, badge, evidence disclosure.
- `src/components/SectionCard.astro` — the shared detail-page card shell.
- `src/components/Icon.astro` — the small inline SVG set.
- `src/components/StatusPanel.astro` — cycle status, deadline slip, tracker.
- `src/components/ApplyBar.astro` — the sticky apply/reason bar.
- `src/components/TimelineSection.astro` — key dates and guide timeline.
- `src/components/DocumentsSection.astro` — documents checklist plus details.
- `src/components/StepsSection.astro` — how to apply and tips.
- `src/components/DetailsSection.astro` — seats, location, contact, other.
- `tests/unit/details.test.ts`
- `tests/unit/detail-render.test.ts`
- `docs/details-layer.md`

**Modify**
- `src/lib/schema.ts`, `src/lib/apply.ts`, `src/lib/format.ts` (only if a
  formatting helper is missing), `src/styles/global.css`
- `vitest.config.ts` (wrap in `getViteConfig` so `.astro` components render)
- `src/pages/index.astro`, `src/pages/listing/[slug].astro`,
  `src/pages/archive.astro`, `src/pages/my-applications.astro`,
  `src/pages/about.astro`, `src/pages/404.astro`
- `src/components/ListingCard.astro`, `src/components/FilterBar.astro`,
  `src/components/EmptyState.astro`, `src/components/Pagination.astro`,
  `src/components/Header.astro`, `src/components/Footer.astro`,
  `src/components/FreshnessBanner.astro`, `src/components/VerificationBadge.astro`
- `src/scripts/home.ts`
- `tests/unit/schema.test.ts`, `tests/unit/apply.test.ts`
- `tests/e2e/home.spec.ts`, `tests/e2e/listing.spec.ts`,
  `tests/e2e/archive.spec.ts`, `tests/e2e/meta.spec.ts`,
  `tests/e2e/design-review.spec.ts`

**Delete**
- `src/components/GuideSection.astro` once the listing page stops importing it.

**Do not touch**
- `src/data/programs/*.json`, `src/data/run-status.json`, `scripts/pipeline/**`,
  `.github/workflows/**`, tracker storage keys, `programId`, `cycleId`.

**Out of scope**
- Pipeline extraction and publish of `details` (Plan 2 owns it). This plan
  defines the contract and the renderer; the pipeline will populate it later.
- Auto-publish of new programs, provider keys, discovery changes, social
  connectors, CAPTCHA, logins.
- A brand rename. The product name stays "Scholarship Tracker"; the UI copy
  uses "student benefits" and "opportunities" as the umbrella.
- A bottom navigation, notifications, profile, accounts, or a new icon font.

---

### Task 1: Detail schema and cycle contract

**Files:**
- Modify: `src/lib/schema.ts`
- Test: `tests/unit/schema.test.ts`

**Interfaces:**
- Produces:
  - `DetailValueType = "text" | "number" | "money" | "date" | "boolean" | "list"`
  - `Detail` with `key`, `label`, `value`, `valueType`, optional `unit`,
    optional `currency`, `verification`, and `evidence: { quote, sourceUrl }`.
  - `Cycle.details?: Detail[]`
  - `parseProgram(input: unknown): Program` unchanged.
- `CycleSchema` stays `.strict()`; `details` is optional so every existing
  program file still parses.

- [ ] **Step 1: Write the failing tests**

Add to `tests/unit/schema.test.ts`:

```ts
const detail = {
  key: 'seats.remaining',
  label: 'Seats remaining',
  value: 120,
  valueType: 'number',
  unit: 'seats',
  verification: 'verified',
  evidence: {
    quote: '120 seats remain open for the current intake.',
    sourceUrl: 'https://example.gov.pk/youth-card',
  },
}

test('a cycle accepts a typed detail with evidence', () => {
  const ok = structuredClone(seed)
  ok.cycles[0].details = [detail]
  expect(parseProgram(ok).cycles[0].details?.[0].key).toBe('seats.remaining')
})

test('a cycle without details still parses', () => {
  const ok = structuredClone(seed)
  delete ok.cycles[0].details
  expect(parseProgram(ok).cycles[0].details).toBeUndefined()
})

test('a detail without evidence is rejected', () => {
  const bad = structuredClone(seed)
  bad.cycles[0].details = [{ ...detail, evidence: undefined }]
  expect(() => parseProgram(bad)).toThrow()
})

test('a date detail needs an ISO date', () => {
  const bad = structuredClone(seed)
  bad.cycles[0].details = [
    { ...detail, valueType: 'date', value: 'next Friday', unit: null },
  ]
  expect(() => parseProgram(bad)).toThrow()
})

test('a money detail needs a three-letter currency', () => {
  const bad = structuredClone(seed)
  bad.cycles[0].details = [
    { ...detail, valueType: 'money', value: 1400, currency: null },
  ]
  expect(() => parseProgram(bad)).toThrow()
})

test('an unknown detail value type is rejected', () => {
  const bad = structuredClone(seed)
  bad.cycles[0].details = [{ ...detail, valueType: 'rating' }]
  expect(() => parseProgram(bad)).toThrow()
})

test('an unknown cycle field is still rejected', () => {
  const bad = structuredClone(seed)
  bad.cycles[0].surprise = true
  expect(() => parseProgram(bad)).toThrow()
})
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run tests/unit/schema.test.ts`
Expected: FAIL because `details` is not in `CycleSchema` and the unknown
detail value type is accepted.

- [ ] **Step 3: Implement the schema**

In `src/lib/schema.ts`, add:

```ts
export const DETAIL_VALUE_TYPES = [
  "text",
  "number",
  "money",
  "date",
  "boolean",
  "list",
] as const
export type DetailValueType = (typeof DETAIL_VALUE_TYPES)[number]

const DetailValueSchema = z.union([
  z.string(),
  z.number(),
  z.boolean(),
  z.array(z.string()),
])

export const DetailSchema = z
  .object({
    key: z.string().regex(/^[a-z0-9]+(?:\.[a-z0-9]+)*$/, "expected lowercase dot path"),
    label: z.string().min(1),
    value: DetailValueSchema,
    valueType: z.enum(DETAIL_VALUE_TYPES),
    unit: z.string().min(1).nullable().optional(),
    currency: z.string().regex(/^[A-Z]{3}$/).nullable().optional(),
    verification: z.enum(VERIFICATION_STATUSES),
    evidence: z
      .object({
        quote: z.string().min(1),
        sourceUrl: HttpsUrl,
      })
      .strict(),
  })
  .strict()
  .superRefine((detail, ctx) => {
    const fail = (path: string, message: string) =>
      ctx.addIssue({ code: "custom", path: [path], message })

    switch (detail.valueType) {
      case "text":
        if (typeof detail.value !== "string") fail("value", "text details need a string value")
        break
      case "number":
        if (typeof detail.value !== "number") fail("value", "number details need a numeric value")
        break
      case "money":
        if (typeof detail.value !== "number") fail("value", "money details need a numeric value")
        if (!detail.currency) fail("currency", "money details need a three-letter currency")
        break
      case "date":
        if (typeof detail.value !== "string" || !DATE_RE.test(detail.value)) {
          fail("value", "date details need a YYYY-MM-DD value")
        }
        break
      case "boolean":
        if (typeof detail.value !== "boolean") fail("value", "boolean details need true or false")
        break
      case "list":
        if (
          !Array.isArray(detail.value) ||
          detail.value.some((item) => typeof item !== "string")
        ) {
          fail("value", "list details need an array of strings")
        }
        break
    }
  })

export type Detail = z.infer<typeof DetailSchema>
```

Add to `CycleSchema` after `evidence`:

```ts
details: z.array(DetailSchema).optional(),
```

Do not add `details` to `ProgramSchema`. Do not make it default `[]`: an
optional field avoids rewriting every published program file with an empty
array.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run tests/unit/schema.test.ts`
Expected: PASS, including the seven new tests.

- [ ] **Step 5: Run the type check**

Run: `npm run typecheck`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add src/lib/schema.ts tests/unit/schema.test.ts
git commit -m "feat: add optional cycle details schema"
```

---

### Task 2: Detail grouping, classification, and value text

**Files:**
- Create: `src/lib/details.ts`
- Create: `tests/unit/details.test.ts`

**Interfaces:**
- Consumes: `Detail` from `src/lib/schema.ts`, `formatDate` and `formatMoney`
  from `src/lib/format.ts`.
- Produces:
  - `DetailKind = "text" | "long-text" | "number" | "money" | "date" | "boolean" | "list" | "chips" | "checklist"`
  - `DetailGroup = { key: string; label: string; details: Detail[] }`
  - `groupDetails(details: Detail[]): DetailGroup[]`
  - `detailsForGroup(details: Detail[], groupKey: string): Detail[]`
  - `detailKind(detail: Detail): DetailKind`
  - `detailValueText(detail: Detail): string`
  - `detailAnchorId(cycleId: string, key: string): string`

- [ ] **Step 1: Write the failing tests**

Create `tests/unit/details.test.ts`:

```ts
import { expect, test } from 'vitest'
import {
  detailAnchorId,
  detailKind,
  detailValueText,
  detailsForGroup,
  groupDetails,
} from '../../src/lib/details'
import type { Detail } from '../../src/lib/schema'

function detail(overrides: Partial<Detail> = {}): Detail {
  return {
    key: 'seats.remaining',
    label: 'Seats remaining',
    value: 120,
    valueType: 'number',
    unit: 'seats',
    verification: 'verified',
    evidence: {
      quote: '120 seats remain open.',
      sourceUrl: 'https://example.gov.pk/youth-card',
    },
    ...overrides,
  } as Detail
}

test('groups known prefixes in a stable order and puts unknown keys last', () => {
  const groups = groupDetails([
    detail({ key: 'contact.phone', label: 'Phone', value: '021 1234', valueType: 'text' }),
    detail({ key: 'seats.total', label: 'Total seats', value: 500 }),
    detail({ key: 'mystery.field', label: 'Mystery', value: 'new', valueType: 'text' }),
    detail({ key: 'location.districts', label: 'Districts', value: ['Karachi'], valueType: 'list' }),
  ])
  expect(groups.map((group) => group.key)).toEqual(['seats', 'location', 'contact', 'other'])
  expect(groups.at(-1)?.label).toBe('Additional details')
})

test('detailsForGroup returns only the requested group', () => {
  const all = [detail(), detail({ key: 'location.districts', value: ['Karachi'], valueType: 'list' })]
  expect(detailsForGroup(all, 'seats')).toHaveLength(1)
  expect(detailsForGroup(all, 'location')).toHaveLength(1)
  expect(detailsForGroup(all, 'funding')).toEqual([])
})

test('location lists become chips, document lists become checklists, other lists stay lists', () => {
  expect(detailKind(detail({ key: 'location.districts', value: ['Karachi'], valueType: 'list' }))).toBe('chips')
  expect(detailKind(detail({ key: 'documents.extra', value: ['CNIC'], valueType: 'list' }))).toBe('checklist')
  expect(detailKind(detail({ key: 'eligibility.rules', value: ['Age 18+'], valueType: 'list' }))).toBe('list')
})

test('long text becomes a disclosure and short text stays a paragraph', () => {
  expect(detailKind(detail({ value: 'a'.repeat(281), valueType: 'text' }))).toBe('long-text')
  expect(detailKind(detail({ value: 'a'.repeat(280), valueType: 'text' }))).toBe('text')
})

test('a provisional date detail never returns a date', () => {
  const provisional = detail({
    key: 'timeline.results',
    label: 'Results date',
    value: '2027-06-15',
    valueType: 'date',
    verification: 'provisional',
  })
  expect(detailValueText(provisional)).toBe('Not confirmed')
})

test('a verified date detail formats the date', () => {
  const verified = detail({
    key: 'timeline.results',
    label: 'Results date',
    value: '2027-06-15',
    valueType: 'date',
    verification: 'verified',
  })
  expect(detailValueText(verified)).toBe('15 Jun 2027')
})

test('money, number, boolean and list values format predictably', () => {
  expect(
    detailValueText(
      detail({ value: 1400, valueType: 'money', currency: 'EUR', unit: 'per month' }),
    ),
  ).toBe('€1,400 per month')
  expect(detailValueText(detail())).toBe('120 seats')
  expect(detailValueText(detail({ value: true, valueType: 'boolean' }))).toBe('Yes')
  expect(
    detailValueText(
      detail({ value: ['Karachi', 'Hyderabad'], valueType: 'list' }),
    ),
  ).toBe('Karachi, Hyderabad')
})

test('a twelve-item list keeps every item', () => {
  const items = Array.from({ length: 12 }, (_, index) => `District ${index + 1}`)
  const text = detailValueText(detail({ value: items, valueType: 'list' }))
  expect(text.split(', ')).toHaveLength(12)
})

test('anchor ids are stable and safe for dots', () => {
  expect(detailAnchorId('2027', 'seats.remaining')).toBe('detail-2027-seats-remaining')
})
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run tests/unit/details.test.ts`
Expected: FAIL because `src/lib/details.ts` does not exist.

- [ ] **Step 3: Implement `src/lib/details.ts`**

Use this group table and order:

```ts
const GROUP_LABELS: Record<string, string> = {
  seats: "Seats and quota",
  location: "Eligible districts",
  eligibility: "Eligibility details",
  funding: "Funding details",
  documents: "Documents",
  contact: "Contact",
  timeline: "Timeline details",
}
const GROUP_ORDER = [
  "seats",
  "location",
  "eligibility",
  "funding",
  "documents",
  "contact",
  "timeline",
] as const
const OTHER = "other"
```

Implement:

- `groupKeyFor(detail)`: first segment of `key`; return the known prefix or
  `other`.
- `groupDetails(details)`: build a `Map`, preserve detail order inside each
  group, then return known groups in `GROUP_ORDER`, then `other`, skipping
  empty groups.
- `detailsForGroup(details, groupKey)`: filter by `groupKeyFor`.
- `detailKind(detail)`:
  - `date` → `date`; `money` → `money`; `boolean` → `boolean`;
    `number` → `number`.
  - `list` → `chips` for `location`, `checklist` for `documents`, else `list`.
  - `text` → `long-text` when `value.length > 280`, else `text`.
- `detailValueText(detail)`:
  - date: `verification === "verified" ? formatDate(value) : "Not confirmed"`.
  - money: `formatMoney(value, currency ?? "")`, append `unit` when present.
  - number: `value.toLocaleString("en-GB")`, append `unit` when present.
  - boolean: `"Yes"` / `"No"`.
  - list: `value.join(", ")`.
  - text: `value`.
  - The schema refinement guarantees the runtime type; use narrow casts where
    TypeScript needs them. Do not add `any`.
- `detailAnchorId(cycleId, key)`: `detail-${cycleId}-${key.replaceAll(".", "-")}`.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run tests/unit/details.test.ts`
Expected: PASS, including the provisional-date and unknown-prefix tests.

- [ ] **Step 5: Run the full unit suite**

Run: `npm test`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add src/lib/details.ts tests/unit/details.test.ts
git commit -m "feat: add detail grouping and render classification"
```

---

### Task 3: Detail renderer components

**Files:**
- Create: `src/components/DetailValue.astro`
- Create: `src/components/DetailList.astro`
- Create: `tests/unit/detail-render.test.ts`
- Modify: `vitest.config.ts`
- Modify: `src/styles/global.css`
- Test: `tests/unit/details.test.ts` (already covers the logic),
  `tests/e2e/listing.spec.ts` (safe absence)

**Interfaces:**
- Consumes: `Detail`, `DetailKind`, `detailKind`, `detailValueText`,
  `detailAnchorId`, `groupDetails`.
- Produces:
  - `DetailValue` props: `{ detail: Detail; cycleId: string }`
  - `DetailList` props:
    `{ cycleId: string; details: Detail[]; groupKeys?: string[]; headingLevel?: 2 | 3 }`
- `DetailList` renders nothing when the filtered groups are empty. It never
  renders a raw JSON value.

- [ ] **Step 1: Add the safe-absence e2e test**

In `tests/e2e/listing.spec.ts`, add:

```ts
test('a listing without details renders no empty More details section', async ({ page }) => {
  await page.goto('/listing/chevening-pakistan/')
  await expect(page.getByRole('heading', { name: /more details/i })).toHaveCount(0)
  await expect(page.locator('[data-detail-row]')).toHaveCount(0)
})
```

- [ ] **Step 2: Run the guard**

Run: `npx playwright test tests/e2e/listing.spec.ts -g "no empty More details"`

Expected: PASS. The test asserts absence, so it passes before the section is
wired. Keep it as a regression guard; it becomes meaningful once Task 6 wires
`DetailsSection` and the seed data still has no details. If it ever fails,
a `details` field has leaked into the seed data or an empty card is rendering.

- [ ] **Step 3: Implement `DetailValue.astro`**

```astro
---
import type { Detail } from '../lib/schema'
import { detailAnchorId, detailKind, detailValueText } from '../lib/details'

interface Props {
  detail: Detail
  cycleId: string
}
const { detail, cycleId } = Astro.props
const kind = detailKind(detail)
const text = detailValueText(detail)
const id = detailAnchorId(cycleId, detail.key)
---

{kind === 'date' && detail.verification === 'verified' ? (
  <time datetime={String(detail.value)}>{text}</time>
) : kind === 'date' ? (
  <span class="detail-value detail-value--unconfirmed">Not confirmed</span>
) : kind === 'long-text' ? (
  <details class="detail-long">
    <summary>Read full note</summary>
    <p>{text}</p>
  </details>
) : kind === 'chips' ? (
  <ul class="detail-chips" aria-label={detail.label}>
    {(detail.value as string[]).map((item) => <li>{item}</li>)}
  </ul>
) : kind === 'checklist' ? (
  <ul class="document-checklist">
    {(detail.value as string[]).map((item, index) => (
      <li>
        <label>
          <input type="checkbox" id={`${id}-${index}`} />
          {item}
        </label>
      </li>
    ))}
  </ul>
) : kind === 'list' ? (
  <ul class="detail-list">
    {(detail.value as string[]).map((item) => <li>{item}</li>)}
  </ul>
) : (
  <span class={kind === 'number' || kind === 'money' ? 'detail-value detail-value--number' : 'detail-value'}>
    {text}
  </span>
)}
```

Keep the markup inside one branch per kind;
do not render a wrapper that adds a second `<time>` for a date.

- [ ] **Step 4: Implement `DetailList.astro`**

```astro
---
import type { Detail } from '../lib/schema'
import { detailAnchorId, groupDetails } from '../lib/details'
import DetailValue from './DetailValue.astro'
import VerificationBadge from './VerificationBadge.astro'

interface Props {
  cycleId: string
  details: Detail[]
  groupKeys?: string[]
  headingLevel?: 2 | 3
}
const { cycleId, details, groupKeys, headingLevel = 3 } = Astro.props
const groups = groupDetails(details).filter(
  (group) => !groupKeys || groupKeys.includes(group.key),
)
const Heading = headingLevel === 2 ? 'h2' : 'h3'
---

{groups.map((group) => (
  <section class="detail-group" aria-labelledby={`${cycleId}-${group.key}-title`}>
    <Heading id={`${cycleId}-${group.key}-title`} class="detail-group__title">
      {group.label}
    </Heading>
    <dl class="detail-rows">
      {group.details.map((detail) => (
        <div class="detail-row" id={detailAnchorId(cycleId, detail.key)} data-detail-row>
          <dt>
            <span class="detail-row__label">{detail.label}</span>
            <VerificationBadge label="Status" status={detail.verification} />
          </dt>
          <dd>
            <DetailValue detail={detail} cycleId={cycleId} />
            <details class="detail-evidence">
              <summary>Source quote</summary>
              <blockquote>{detail.evidence.quote}</blockquote>
              <a href={detail.evidence.sourceUrl} rel="noopener noreferrer">
                View source
              </a>
            </details>
          </dd>
        </div>
      ))}
    </dl>
  </section>
))}
```

- [ ] **Step 5: Add the component render test**

Wrap the Vitest config so it can compile `.astro` files:

```ts
// vitest.config.ts
import { getViteConfig } from 'astro/config'

export default getViteConfig({
  test: {
    environment: 'node',
    include: ['tests/unit/**/*.test.ts'],
  },
})
```

This was verified against the existing suite: 27 files, 226 tests, all pass.

Create `tests/unit/detail-render.test.ts`:

```ts
import { expect, test } from 'vitest'
import { experimental_AstroContainer as AstroContainer } from 'astro/container'
import DetailList from '../../src/components/DetailList.astro'
import type { Detail } from '../../src/lib/schema'

function detail(overrides: Partial<Detail> = {}): Detail {
  return {
    key: 'seats.remaining',
    label: 'Seats remaining',
    value: 120,
    valueType: 'number',
    unit: 'seats',
    verification: 'verified',
    evidence: {
      quote: '120 seats remain open.',
      sourceUrl: 'https://example.gov.pk/youth-card',
    },
    ...overrides,
  } as Detail
}

async function render(details: Detail[]): Promise<string> {
  const container = await AstroContainer.create()
  return container.renderToString(DetailList, {
    props: { cycleId: '2027', details },
  })
}

test('a verified date detail renders a real time element', async () => {
  const html = await render([
    detail({
      key: 'timeline.results',
      label: 'Results date',
      value: '2027-06-15',
      valueType: 'date',
    }),
  ])
  expect(html).toContain('<time datetime="2027-06-15">15 Jun 2027</time>')
})

test('a provisional date detail renders no date and no time element', async () => {
  const html = await render([
    detail({
      key: 'timeline.results',
      label: 'Results date',
      value: '2027-06-15',
      valueType: 'date',
      verification: 'provisional',
    }),
  ])
  expect(html).toContain('Not confirmed')
  expect(html).not.toContain('<time')
  expect(html).not.toContain('2027-06-15')
})

test('an unknown key lands in Additional details with its evidence', async () => {
  const html = await render([
    detail({ key: 'mystery.field', label: 'Mystery fact', value: 'new', valueType: 'text' }),
  ])
  expect(html).toContain('Additional details')
  expect(html).toContain('Mystery fact')
  expect(html).toContain('new')
  expect(html).toContain('120 seats remain open.')
  expect(html).toContain('https://example.gov.pk/youth-card')
})

test('an empty detail list renders nothing', async () => {
  expect((await render([])).trim()).toBe('')
})
```

- [ ] **Step 6: Run the render test**

Run: `npx vitest run tests/unit/detail-render.test.ts`
Expected: PASS. The provisional-date test is the trust guard: it fails if the
component ever emits `<time>` or the ISO date for an unconfirmed detail.

- [ ] **Step 7: Add the detail styles**

Append a `Details layer` section to `src/styles/global.css`. Use tokens only:

```css
.detail-group { margin-top: var(--space-5); }
.detail-group__title { margin: 0 0 var(--space-3); font-size: var(--type-xl); }
.detail-rows { display: grid; gap: var(--space-3); margin: 0; }
.detail-row { min-width: 0; padding: var(--space-3) 0; border-top: 1px solid var(--color-border); }
.detail-row dt { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-2); }
.detail-row__label { font-weight: 600; }
.detail-row dd { min-width: 0; margin: var(--space-2) 0 0; }
.detail-value { overflow-wrap: anywhere; }
.detail-value--number { font-family: var(--font-mono); font-variant-numeric: tabular-nums; }
.detail-value--unconfirmed { color: var(--color-text-muted); font-weight: 600; }
.detail-chips { display: flex; flex-wrap: wrap; gap: var(--space-2); margin: 0; padding: 0; list-style: none; }
.detail-chips li { max-width: 100%; padding: var(--space-1) var(--space-2); border-radius: var(--radius-pill); background: var(--color-surface-alt); font-size: var(--type-sm); overflow-wrap: anywhere; }
.detail-evidence { margin-top: var(--space-2); }
.detail-evidence summary { display: inline-flex; align-items: center; min-height: 2.75rem; cursor: pointer; color: var(--color-accent); font-size: var(--type-sm); font-weight: 600; }
.detail-evidence blockquote { margin: var(--space-2) 0; padding-left: var(--space-3); border-left: 3px solid var(--color-accent-soft); color: var(--color-text-muted); font-size: var(--type-sm); }
.detail-long summary { display: inline-flex; align-items: center; min-height: 2.75rem; cursor: pointer; color: var(--color-accent); font-weight: 600; }
```

Add `overflow-wrap: anywhere` to `.detail-row`, `.detail-chips li` and
`.detail-value` so a long district name cannot overflow at 360px. Do not use
`line-clamp`, `text-overflow: ellipsis`, or fixed widths.

- [ ] **Step 8: Run typecheck and the relevant tests**

Run: `npm run typecheck && npm test`
Expected: PASS, including the new component render test.

Run: `npm run build`
Expected: PASS.

- [ ] **Step 9: Commit**

```bash
git add src/components/DetailValue.astro src/components/DetailList.astro src/styles/global.css tests/e2e/listing.spec.ts tests/unit/detail-render.test.ts vitest.config.ts
git commit -m "feat: render cycle details with evidence"
```

---

### Task 4: Site shell — header, footer, freshness strip, shared tokens

**Files:**
- Modify: `src/components/Header.astro`
- Modify: `src/components/Footer.astro`
- Modify: `src/components/FreshnessBanner.astro`
- Modify: `src/layouts/BaseLayout.astro` (only if a wrapper class is needed)
- Modify: `src/styles/global.css`
- Test: `tests/e2e/layout.spec.ts`, `tests/e2e/freshness.spec.ts`,
  `tests/e2e/design-review.spec.ts`

**Interfaces:**
- Keeps: `banner`, `contentinfo`, the theme toggle, the skip link, the three
  nav links, `data-testid="freshness-banner"`, `data-freshness-*`, and the
  demo text.
- Produces: `.site-brand__name`, `.site-brand__sub`, `.site-footer__meta`,
  and the shared `--shadow-card` / `--shadow-raised` tokens.

- [ ] **Step 1: Add the shell e2e guards**

In `tests/e2e/design-review.spec.ts`, add:

```ts
for (const route of routes) {
  test(`at most one visible primary action on ${route.name}`, async ({ page }) => {
    await page.goto(route.path)
    const count = await page.locator('.button--primary:visible').count()
    expect(count).toBeLessThanOrEqual(1)
    // The closed Chevening cycle is the one legitimate zero: Apply is hidden
    // and the apply bar explains why. Every other default page has one.
    if (route.name !== 'listing') expect(count).toBe(1)
  })
}
```

Do not require one primary on the listing route. The brief says Apply appears
only for a verified, open cycle; the seed listing is closed, so zero is
correct there. The automatic fail is more than one primary, not fewer.

- [ ] **Step 2: Run the guard**

Run: `npx playwright test tests/e2e/design-review.spec.ts -g "at most one visible primary"`
Expected: PASS on the current shell except for any route that currently has a
second primary action. Record the failures; they are the work for Tasks 5–7.

- [ ] **Step 3: Restyle the header**

Keep the brand mark and the three links. Add a subtitle under the product
name:

```astro
<span class="site-brand__name">{APP_NAME}</span>
<span class="site-brand__sub">Student benefits · Sindh &amp; Pakistan</span>
```

Keep the theme toggle exactly as it is. Do not add notification, profile or
menu icons. Do not add a bottom navigation. Keep the header static; do not
make it fixed. Add a hairline bottom border and a max-width container.

- [ ] **Step 4: Restyle the footer**

Two rows inside the existing `contentinfo`:

```astro
<p class="site-footer__note">…existing disclaimer…</p>
<p class="site-footer__meta">Official sources only · No account · No tracking</p>
<a class="site-footer__link" href={reportURL}>Report an issue or correction</a>
```

Keep the disclaimer's meaning. Do not add social links or a newsletter.

- [ ] **Step 5: Restyle the freshness strip**

Keep the element, attributes, hidden logic, dismiss behavior and text. Change
the visual treatment to a slim strip: `--color-surface-alt` background, a
1px border, a mono label, and a 44px dismiss target. Do not turn it into a
green card. Do not remove the demo text.

- [ ] **Step 6: Add shared tokens and shell styles**

In `src/styles/global.css` `:root`, add:

```css
--shadow-card: 0 1px 2px color-mix(in srgb, var(--color-text) 8%, transparent);
--shadow-raised: 0 10px 30px color-mix(in srgb, var(--color-text) 12%, transparent);
```

Add `.site-brand__name`, `.site-brand__sub`, `.site-footer__meta`. Use
`--type-xs` or `--type-sm` for the subtitle; body copy stays at least 16px.
Ensure the header and footer have no fixed pixel widths. Use a hairline
`border-bottom` on `.site-header` rather than an extra element.

- [ ] **Step 7: Run the shell checks**

Run: `npm run typecheck && npm test`
Run: `npx playwright test tests/e2e/layout.spec.ts tests/e2e/freshness.spec.ts`
Expected: PASS. The theme toggle, skip link, banner and nav still work.

- [ ] **Step 8: Commit**

```bash
git add src/components/Header.astro src/components/Footer.astro src/components/FreshnessBanner.astro src/layouts/BaseLayout.astro src/styles/global.css tests/e2e/design-review.spec.ts
git commit -m "feat: refresh site shell"
```

---

### Task 5: Home — masthead, search band, compact feed, proof

**Files:**
- Modify: `src/pages/index.astro`
- Modify: `src/components/ListingCard.astro`
- Modify: `src/components/FilterBar.astro`
- Modify: `src/components/EmptyState.astro`
- Modify: `src/components/Pagination.astro`
- Modify: `src/scripts/home.ts`
- Modify: `src/styles/global.css`
- Test: `tests/e2e/home.spec.ts`, `tests/e2e/design-review.spec.ts`

**Interfaces:**
- `ListingCard` keeps `{ entry: ProgramIndexEntry; officialUrl?: string }`
  and every data attribute the client script uses:
  `data-program-id`, `data-testid="listing-card"`,
  `data-testid={`card-${entry.programId}`}`, `[data-eligible-pill]`,
  `data-testid="closed-badge"`.
- `home.ts` keeps reading `#program-index`, `#listing-grid`,
  `[data-filter-form]`, `[data-filter="sort"]`, the pagination testids and
  `[data-testid="empty-state"]`.
- `home.ts` binds every `[data-testid="clear-filters"]` with
  `querySelectorAll`, not only the first.

- [ ] **Step 1: Add the home card tests**

In `tests/e2e/home.spec.ts`, add:

```ts
test('a home card exposes the fixed slots', async ({ page }) => {
  await page.goto('/')
  const card = page.getByTestId('card-erasmus-mundus-joint-masters')
  await expect(card.getByText(/provisional|verified/i).first()).toBeVisible()
  await expect(card.getByRole('link', { name: 'Erasmus Mundus Joint Masters' })).toBeVisible()
  await expect(card.getByText(/European Education and Culture Executive Agency|EACEA/i).first()).toBeVisible()
  await expect(card.getByText(/master/i).first()).toBeVisible()
  await expect(card.getByText(/fully funded/i).first()).toBeVisible()
  await expect(card.getByText(/european union/i).first()).toBeVisible()
  await expect(card.getByRole('link', { name: /details/i })).toBeVisible()
})

test('a home card title is never truncated at 360px', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 })
  await page.goto('/')
  const title = page.getByTestId('listing-card').first().locator('h3')
  const style = await title.evaluate((node) => getComputedStyle(node))
  expect(style.textOverflow).not.toBe('ellipsis')
  expect(style.whiteSpace).not.toBe('nowrap')
})
```

Chevening is closed, so it is not on the home page. Use an active seed
program. All three active programs currently have a null, unverified deadline,
so their stamp is `Provisional` and their pill says `Not listed` plus
`Check official page`. The fixed-slot test must not expect a date on the home
card.

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx playwright test tests/e2e/home.spec.ts`
Expected: FAIL because the new card slots and the no-truncation rule are not
implemented.

- [ ] **Step 3: Rebuild `ListingCard.astro`**

Use this structure. Keep every test hook.

```astro
<article class="feed-card" data-program-id={entry.programId} data-testid="listing-card">
  <div class="feed-card__inner" data-testid={`card-${entry.programId}`}>
    <div class="feed-card__top">
      <div class="feed-card__identity">
        <span class={stampClass}>{stampText}</span>
        <p class="feed-card__provider">{entry.provider}</p>
      </div>
      <div class="feed-card__deadline">
        {archived ? (
          <span class="deadline-pill deadline-pill--closed">
            <span class="deadline-pill__label">Status</span>
            <span>Applications closed</span>
          </span>
        ) : verifiedDeadline ? (
          <span class="deadline-pill deadline-pill--verified">
            <span class="deadline-pill__label">Deadline</span>
            <time datetime={entry.nextDeadline ?? undefined}>{formatDate(entry.nextDeadline!)}</time>
          </span>
        ) : (
          <span class="deadline-pill deadline-pill--unconfirmed">
            <span class="deadline-pill__label">Deadline</span>
            <span>{deadlineMissing ? 'Not listed' : 'Not confirmed'}</span>
            <span class="deadline-pill__note">Check official page</span>
          </span>
        )}
      </div>
    </div>

    <h3 class="feed-card__title">
      <a href={`/listing/${entry.programId}/`}>{entry.title}</a>
    </h3>

    <div class="feed-card__meta">
      <ul class="feed-card__tags" aria-label="Opportunity details">
        {entry.fundedLevels.map((level) => <li class="badge">{studyLevelLabel(level)}</li>)}
        <li class="badge badge--funding">{fundingLabel(entry.fundingType)}</li>
        <li class="badge">{entry.country}</li>
      </ul>
      <a class="feed-card__details" href={`/listing/${entry.programId}/`} aria-label={`Details for ${entry.title}`}>Details</a>
    </div>

    <p class="feed-card__flags">
      <span class="badge badge--eligible" data-eligible-pill hidden={!entry.likelyEligibleFor.includes('bachelor')}>
        Likely eligible
      </span>
      {archived && <span class="badge badge--closed" data-testid="closed-badge">Closed</span>}
    </p>

    {archived && officialUrl && (
      <a class="feed-card__official" href={officialUrl} rel="noopener noreferrer">
        View official page (closed cycle)
      </a>
    )}
  </div>
</article>
```

Keep the existing stamp text: `Archived`, `Verified`, `Provisional`. Do not
show a date when `deadlineVerified` is false. Do not clamp the title. Do not
use `text-overflow: ellipsis`.

- [ ] **Step 4: Rebuild the home composition**

Keep the server-rendered entries, the JSON index, the deadline desk, the
proof quote and the `noscript` note. Change:

- Masthead eyebrow: `Verified student benefits register · Sindh & Pakistan`.
- H1: `Find support you can actually apply for.`
- Lede: keep the current meaning, replace "scholarship" with "opportunity"
  where it refers to the whole register.
- Primary link: `Find support`, `href="#find"`.
- Deadline desk: keep the three verified deadlines and the honest empty
  state.
- Search band: `FilterBar`, then the results toolbar and sort. Remove the
  `register__head` row (Source / Scholarship / Deadline); the card carries
  its own labels.
- Feed wrapper: `<div id="listing-grid" class="feed" data-list-status="active">`.
- Proof section: keep the real evidence quote and the three labels.
- Count copy: `{entries.length} opportunities`.
- Keep the word "scholarship" in the page `<BaseLayout description>` (for
  example, "scholarships and student benefits") or update
  `tests/e2e/meta.spec.ts` in the same commit. The existing meta test asserts
  that the home description contains "scholarship".

Do not add a hero gradient, a "Live Feed" badge, a notification icon, a
profile icon, or a bottom navigation.

- [ ] **Step 5: Restyle `FilterBar.astro`**

Wrap the search in `.filter-search` and the other controls in
`.filter-controls`. Keep the same ids, labels, `data-filter` values and the
seven decision controls. Add a clear button in the search row:

```astro
<button type="button" class="button--quiet filter-clear" data-testid="clear-filters">
  Clear
</button>
```

The `EmptyState` keeps its own clear button. Update `home.ts`:

```ts
const clears = Array.from(
  document.querySelectorAll<HTMLButtonElement>('[data-testid="clear-filters"]'),
)
if (!grid || !form || !count || !empty || !pagination || !pageStatus || clears.length === 0) return
```

and bind `clear` inside the loop. Do not change the filter logic.

- [ ] **Step 6: Restyle the empty state and pagination**

Keep the testids and behavior. Change the default copy to "No opportunities
match these filters". Keep the clear button quiet. Pagination stays quiet,
with 44px buttons and a visible page status.

- [ ] **Step 7: Update the count copy in `home.ts`**

Change the results text to:

```ts
count.textContent = `${filtered.length} ${filtered.length === 1 ? 'opportunity' : 'opportunities'}`
```

Do not change the filtering, sorting, URL sync, pagination or eligible-pill
logic.

- [ ] **Step 8: Add the home styles**

Add to `src/styles/global.css`:

```css
.feed { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--space-3); }
.feed-card { min-width: 0; background: var(--color-surface); border-radius: var(--radius-medium); box-shadow: var(--shadow-card); }
.feed-card__inner { display: grid; gap: var(--space-3); padding: var(--space-4); }
.feed-card__top { display: flex; flex-wrap: wrap; align-items: flex-start; justify-content: space-between; gap: var(--space-2); }
.feed-card__identity { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-2); min-width: 0; }
.feed-card__provider { margin: 0; color: var(--color-text-muted); font-size: var(--type-sm); overflow-wrap: anywhere; }
.feed-card__title { margin: 0; font-size: var(--type-xl); line-height: var(--leading-xl); overflow-wrap: anywhere; }
.feed-card__title a { color: var(--color-text); text-decoration: none; }
.feed-card__title a:hover { color: var(--color-accent-strong); text-decoration: underline; }
.feed-card__meta { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: var(--space-2); }
.feed-card__tags { display: flex; flex-wrap: wrap; gap: var(--space-2); margin: 0; padding: 0; list-style: none; }
.feed-card__details { display: inline-flex; align-items: center; min-height: 2.75rem; font-weight: 600; }
.feed-card__flags { margin: 0; }
.deadline-pill { display: inline-flex; flex-direction: column; gap: 0.1rem; padding: var(--space-1) var(--space-2); border-radius: var(--radius-small); background: var(--color-accent-soft); color: var(--color-accent-strong); font-family: var(--font-mono); font-size: var(--type-sm); white-space: nowrap; }
.deadline-pill--unconfirmed { background: var(--color-surface-alt); color: var(--color-text-muted); }
.deadline-pill--closed { background: var(--color-surface-alt); color: var(--color-text-muted); }
.deadline-pill__label { font-size: var(--type-xs); letter-spacing: 0.04em; text-transform: uppercase; }
.deadline-pill__note { font-size: var(--type-xs); letter-spacing: 0.02em; }
@media (min-width: 60rem) { .feed { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
```

Keep the existing `.badge`, `.stamp`, `.button--primary`, `.button--quiet`
styles. Remove `.register-row*` and `.register__head` only after no page uses
them.

- [ ] **Step 9: Run the home checks**

Run: `npm run typecheck && npm test`
Run: `npx playwright test tests/e2e/home.spec.ts tests/e2e/layout.spec.ts`
Expected: PASS, including the fixed-slot test and the no-truncation test.

- [ ] **Step 10: Commit**

```bash
git add src/pages/index.astro src/components/ListingCard.astro src/components/FilterBar.astro src/components/EmptyState.astro src/components/Pagination.astro src/scripts/home.ts src/styles/global.css tests/e2e/home.spec.ts
git commit -m "feat: rebuild home as compact verified feed"
```

---

### Task 6: Listing dossier — header, status rail, sections, sticky apply bar

**Files:**
- Modify: `src/pages/listing/[slug].astro`
- Create: `src/components/Icon.astro`
- Create: `src/components/SectionCard.astro`
- Create: `src/components/StatusPanel.astro`
- Create: `src/components/ApplyBar.astro`
- Create: `src/components/TimelineSection.astro`
- Create: `src/components/DocumentsSection.astro`
- Create: `src/components/StepsSection.astro`
- Create: `src/components/DetailsSection.astro`
- Modify: `src/lib/apply.ts`
- Delete: `src/components/GuideSection.astro`
- Modify: `src/styles/global.css`
- Test: `tests/unit/apply.test.ts`, `tests/e2e/listing.spec.ts`,
  `tests/e2e/tracker.spec.ts`, `tests/e2e/a11y.spec.ts`,
  `tests/e2e/design-review.spec.ts`

**Interfaces:**
- `apply.ts` adds `applyReason(cycle: Cycle): string`; `canApply` is
  unchanged. Move the existing local function from `[slug].astro` without
  changing its messages.
- `SectionCard` props:
  `{ id: string; title: string; icon?: IconName; tone?: "default" | "quiet"; headingLevel?: 2 | 3 }`
  plus a default slot.
- `StatusPanel` props: `{ program: Program; cycle: Cycle; panelId: string }`.
- `ApplyBar` props:
  `{ cycle: Cycle; label: string; officialUrl: string }`.
- `TimelineSection` props:
  `{ panelId: string; cycle: Cycle; timeline: string[]; details: Detail[] }`.
- `DocumentsSection` props:
  `{ panelId: string; documents: string[]; cycleId: string; details: Detail[] }`.
- `StepsSection` props: `{ panelId: string; steps: string[]; tips: string[] }`.
- `DetailsSection` props: `{ cycleId: string; details: Detail[] }`.

- [ ] **Step 1: Add the apply-reason tests**

In `tests/unit/apply.test.ts`, add:

```ts
import { applyReason } from '../../src/lib/apply'

test('a closed cycle explains why Apply is hidden', () => {
  expect(applyReason(cycle({ status: 'closed' }))).toBe('Applications are closed for this cycle.')
})

test('an unverified apply link explains why Apply is hidden', () => {
  expect(
    applyReason(cycle({ verification: { ...cycle().verification, applyUrl: 'provisional' } })),
  ).toBe('Apply link not verified — check official page.')
})

test('a missing apply URL explains why Apply is hidden', () => {
  expect(applyReason(cycle({ apply: { url: null, portalName: null, fee: null } }))).toBe(
    'No application link listed — check official page.',
  )
})

test('a live verified cycle has no reason text', () => {
  expect(applyReason(cycle())).toBe('')
})
```

- [ ] **Step 2: Run the apply tests to verify they fail**

Run: `npx vitest run tests/unit/apply.test.ts`
Expected: FAIL because `applyReason` is not exported.

- [ ] **Step 3: Move `applyReason` into `src/lib/apply.ts`**

Keep the exact messages. Use `isClosed` logic inline:

```ts
export function applyReason(cycle: Cycle): string {
  if (cycle.status === "closed" || cycle.status === "archived") {
    return "Applications are closed for this cycle."
  }
  if (cycle.verification.applyUrl !== "verified") {
    return "Apply link not verified — check official page."
  }
  if (cycle.apply.url === null) {
    return "No application link listed — check official page."
  }
  return ""
}
```

Run the tests → PASS. Remove the local copy from `[slug].astro` in Step 10.

- [ ] **Step 4: Create the icon set**

Create `src/lib/icons.ts`:

```ts
export const ICON_NAMES = [
  "calendar",
  "check",
  "wallet",
  "document",
  "pin",
  "info",
  "source",
  "arrow-right",
] as const
export type IconName = (typeof ICON_NAMES)[number]
```

Create `Icon.astro`. Support exactly those names. Render a 20×20 inline SVG
with `stroke="currentColor"`, `fill="none"`, `aria-hidden="true"` and
`focusable="false"`. Import `type IconName` from `../lib/icons`. Do not add an
icon font or emoji.

- [ ] **Step 5: Create `SectionCard.astro`**

```astro
---
import Icon from './Icon.astro'
import type { IconName } from '../lib/icons'
interface Props {
  id: string
  title: string
  icon?: IconName
  tone?: 'default' | 'quiet'
  headingLevel?: 2 | 3
}
const { id, title, icon, tone = 'default', headingLevel = 2 } = Astro.props
const Heading = headingLevel === 2 ? 'h2' : 'h3'
---
<section class:list={['section-card', `section-card--${tone}`]} aria-labelledby={id}>
  <header class="section-card__head">
    {icon && <span class="section-card__icon"><Icon name={icon} /></span>}
    <Heading id={id} class="section-card__title">{title}</Heading>
  </header>
  <div class="section-card__body"><slot /></div>
</section>
```

Keep the heading level correct: the cycle panel's sections are `h2`; nested
detail groups are `h3`.

- [ ] **Step 6: Create `StatusPanel.astro`**

Move the current status panel markup from `[slug].astro` into this component.
Keep:

- `Cycle status` heading and the status stamp.
- The deadline slip: closed → "Applications closed"; verified → a `<time>`;
  null → "Not listed"; provisional/unverified → "Not confirmed" and "Check
  official page". Never render a date for the last case.
- `VerificationBadge` for deadline and apply link.
- The official page link.
- `TrackerControls` with the same `programId`, `cycle` and `idPrefix`.
- Last checked date and source count.

Remove the Apply button and the `applyReason` paragraph from the panel; the
`ApplyBar` owns the primary action. Keep the tracker save button quiet.

- [ ] **Step 7: Create `ApplyBar.astro`**

```astro
---
import { applyReason, canApply } from '../lib/apply'
import type { Cycle } from '../lib/schema'
interface Props { cycle: Cycle; label: string; officialUrl: string }
const { cycle, label, officialUrl } = Astro.props
const applyUrl = canApply(cycle) ? cycle.apply.url : null
const reason = applyReason(cycle)
---
<div class="apply-bar" data-testid="apply-bar">
  <div class="apply-bar__inner">
    {applyUrl ? (
      <a class="button--primary" href={applyUrl} rel="noopener noreferrer">
        Apply for {label} on the official portal
      </a>
    ) : (
      <p class="apply-reason">{reason}</p>
    )}
    {officialUrl && (
      <a class="apply-bar__official" href={officialUrl} rel="noopener noreferrer">
        Visit official page
      </a>
    )}
  </div>
</div>
```

The official link uses the program's `officialUrl`, not the apply URL. Keep it
quiet. Do not render a dead Apply button.

- [ ] **Step 8: Create the three content sections**

`TimelineSection.astro`:
- Read `cycle.dates` and `cycle.verification.deadline` from the `cycle` prop.
- Use `formatDeadline(cycle.dates.deadline, cycle.verification.deadline)` for
  the deadline row. This is the string the existing e2e test expects.
- Show opens, results and study start with `dateOrNot` (current behavior).
- Render `guide.timeline` as a list when non-empty.
- Render `DetailList` for `groupKeys={['timeline']}`.
- Wrap in `SectionCard` with `icon="calendar"` and title "Key dates and
  timeline".

`DocumentsSection.astro`:
- Render the existing `document-checklist` from `guide.documents`.
- If empty, say "No document list is published for this cycle — check the
  official page."
- Render `DetailList` for `groupKeys={['documents']}` under the core list.
- Wrap in `SectionCard` with `icon="document"` and title "Documents".

`StepsSection.astro`:
- Render `guide.steps` as an ordered list under "How to apply". Keep this
  heading: the existing e2e test looks for it.
- Render `guide.tips` under "Tips from the guide" when non-empty.
- Wrap in `SectionCard` with `icon="check"` and title "How to apply".

- [ ] **Step 9: Create `DetailsSection.astro`**

```astro
---
import DetailList from './DetailList.astro'
import SectionCard from './SectionCard.astro'
import type { Detail } from '../lib/schema'
import { groupDetails } from '../lib/details'
interface Props { cycleId: string; details: Detail[] }
const { cycleId, details } = Astro.props
const groups = groupDetails(details).filter((group) =>
  ['seats', 'location', 'contact', 'other'].includes(group.key),
)
---
{groups.length > 0 && (
  <SectionCard id={`${cycleId}-details-title`} title="More details" icon="info">
    <DetailList cycleId={cycleId} details={details} groupKeys={['seats', 'location', 'contact', 'other']} />
  </SectionCard>
)}
```

If there are no such groups, render nothing. Do not render an empty card.

- [ ] **Step 10: Rewrite the listing page composition**

Keep `getStaticPaths`, the cycle tabs, the JSON data, the tracker, the share
link and the report link. Change the order:

1. Breadcrumb: `← All opportunities`.
2. Header: provider eyebrow, title, stamp, provider name, cycle badge list,
   facts (last updated, official page, funded levels), trust label.
3. Cycle tabs (unchanged).
4. Cycle panel:
   - `.dossier` grid.
   - Rail: `StatusPanel`.
   - Main:
     - `TimelineSection panelId={panelId} cycle={cycle} timeline={program.guide.timeline} details={cycle.details ?? []}`
     - Eligibility section (`SectionCard`, `icon="check"`): keep the current
       `detail-facts`, `EligibilityNote`, and add
       `<DetailList cycleId={cycle.cycleId} details={cycle.details ?? []} groupKeys={['eligibility']} />`.
     - `DocumentsSection`
     - Funding section (`SectionCard`, `icon="wallet"`): keep the
       `FundingBadge`, tuition/stipend facts, other benefits, and add
       `<DetailList ... groupKeys={['funding']} />`.
     - `StepsSection`
     - `DetailsSection`
     - Sources section (`SectionCard`, `icon="source"`): keep the source list
       and evidence list. Do not invent an audit id.
     - Share and report actions.
   - `ApplyBar cycle={cycle} label={cycle.label} officialUrl={program.officialUrl}`
5. Keep `listing.ts`.

Do not change `canApply` gating. Do not render Apply in the status panel.
Do not render a date for a provisional deadline.

- [ ] **Step 11: Add the listing styles**

Add to `src/styles/global.css`:

```css
.dossier { display: grid; grid-template-areas: "rail" "main"; grid-template-columns: minmax(0, 1fr); gap: var(--space-5); }
.dossier__rail { grid-area: rail; min-width: 0; }
.dossier__main { grid-area: main; min-width: 0; display: grid; gap: var(--space-4); max-width: 72ch; }
.section-card { min-width: 0; padding: var(--space-4); border-radius: var(--radius-medium); background: var(--color-surface); box-shadow: var(--shadow-card); }
.section-card__head { display: flex; align-items: center; gap: var(--space-2); margin-bottom: var(--space-3); }
.section-card__icon { display: inline-flex; align-items: center; justify-content: center; width: 2rem; height: 2rem; border-radius: var(--radius-small); background: var(--color-accent-soft); color: var(--color-accent-strong); }
.section-card__title { margin: 0; font-size: var(--type-xl); line-height: var(--leading-xl); }
.section-card__body { min-width: 0; }
.apply-bar { position: sticky; bottom: 0; z-index: 20; margin-top: var(--space-5); background: var(--color-surface); border-top: 1px solid var(--color-border); box-shadow: 0 -4px 20px color-mix(in srgb, var(--color-text) 10%, transparent); }
.apply-bar__inner { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-3); padding: var(--space-3) 0; }
.apply-bar .button--primary { flex: 1 1 16rem; min-height: 2.75rem; }
.apply-bar__official { display: inline-flex; align-items: center; min-height: 2.75rem; font-size: var(--type-sm); font-weight: 600; }
.apply-reason { margin: 0; flex: 1 1 16rem; color: var(--color-text-muted); font-size: var(--type-sm); }
@media (min-width: 60rem) {
  .dossier { grid-template-areas: "main rail"; grid-template-columns: minmax(0, 1fr) 22rem; align-items: start; }
  .dossier__rail { position: sticky; top: var(--space-5); }
}
```

Add `padding-bottom: var(--space-6)` to `.cycle-panel` so the sticky bar does
not cover the last line. Keep `.status-panel` styles. Replace the old
`.dossier` grid rules with the block above; do not leave duplicate
`grid-template-columns` declarations.

- [ ] **Step 12: Delete the old guide component**

Remove the `GuideSection` import and delete
`src/components/GuideSection.astro` once nothing imports it.

- [ ] **Step 13: Run the listing checks**

Run: `npm run typecheck && npm test`
Run: `npm run build`
Run: `npx playwright test tests/e2e/listing.spec.ts tests/e2e/tracker.spec.ts tests/e2e/a11y.spec.ts`
Expected: PASS. The unverified deadline test, the closed-cycle test, the
share-link test and the tracker save test must all still pass.

- [ ] **Step 14: Commit**

```bash
git add src/pages/listing/[slug].astro src/lib/apply.ts src/components/Icon.astro src/components/SectionCard.astro src/components/StatusPanel.astro src/components/ApplyBar.astro src/components/TimelineSection.astro src/components/DocumentsSection.astro src/components/StepsSection.astro src/components/DetailsSection.astro src/styles/global.css tests/unit/apply.test.ts tests/e2e/listing.spec.ts
git rm src/components/GuideSection.astro
git commit -m "feat: rebuild listing dossier with sticky apply"
```

---

### Task 7: Archive, My Applications, About, 404

**Files:**
- Modify: `src/pages/archive.astro`
- Modify: `src/pages/my-applications.astro`
- Modify: `src/pages/about.astro`
- Modify: `src/pages/404.astro`
- Modify: `src/styles/global.css`
- Test: `tests/e2e/archive.spec.ts`, `tests/e2e/tracker.spec.ts`,
  `tests/e2e/meta.spec.ts`, `tests/e2e/a11y.spec.ts`

**Interfaces:**
- Keeps every existing `data-testid`, the archive official link text
  `View official page (closed cycle)`, the exact `Closed` badge text, the
  tracker empty/export/import testids, and the 404 heading.
- Uses the new `.feed`, `.feed-card`, `.filter-band` and `.section-card`
  classes.

- [ ] **Step 1: Add the copy/route guards**

In `tests/e2e/meta.spec.ts`, change the 404 link assertion to the new copy:

```ts
await expect(page.getByRole('link', { name: /browse opportunities/i })).toBeVisible()
```

In `tests/e2e/archive.spec.ts`, keep the existing assertions; add:

```ts
test('archive uses the compact feed without a register header', async ({ page }) => {
  await page.goto('/archive/')
  await expect(page.locator('.register__head')).toHaveCount(0)
  await expect(page.getByTestId('listing-card').first()).toHaveClass(/feed-card/)
})
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx playwright test tests/e2e/meta.spec.ts tests/e2e/archive.spec.ts`
Expected: FAIL on the old 404 copy and the old register header.

- [ ] **Step 3: Rebuild the archive page**

- Page intro: eyebrow `Past opportunities`; heading `Student benefit archive`;
  lede explains closed cycles are kept for reference.
- Aside: `A record, not a live listing`; primary `Browse current
  opportunities`.
- Layout: filter sidebar + `.feed` of `ListingCard` entries with
  `officialUrl`.
- Remove `.register__head`.
- Keep `id="listing-grid"`, `data-list-status="archived"`,
  `id="program-index"` and the `home.ts` import.
- Keep the sort control and the results count; change the count noun to
  `opportunity` / `opportunities`.
- Keep `EmptyState` with "No past opportunities match these filters".

- [ ] **Step 4: Restyle My Applications**

- Page intro: keep `On this device only`, `My applications`, the no-login
  aside, and the privacy link.
- Keep `#tracker-list`, `data-testid="tracker-empty"`, all export/import
  testids and the backup panel.
- Change the empty-state link to `Browse opportunities`.
- Style `.tracker-entry` as a surface card with a header, a countdown row,
  a two-column field grid at 48rem, and a quiet remove button. The markup is
  generated by `tracker-page.ts`; change CSS only, not the JS class names.
- Keep the export button quiet while empty and primary when populated. Do not
  change `tracker-page.ts`.

- [ ] **Step 5: Restyle About**

- Keep the method steps and the real evidence quote.
- Change the umbrella copy from "scholarships" to "student benefits" where it
  refers to the whole register. Keep the word "scholarship" where it is
  accurate.
- Add a section:

```astro
<section class="detail-section" aria-labelledby="new-facts">
  <h2 id="new-facts">New kinds of support, same evidence rule</h2>
  <p>
    A student benefit is not always a scholarship. A scheme can have seats,
    remaining seats, eligible districts, quotas or a hostel place. These facts
    do not fit the fixed home card, so they appear on the detail page under
    headings such as Seats and quota or Eligible districts. Each fact keeps its
    own label, value, verification label and source quote. A fact we have never
    seen before goes under Additional details instead of being dropped.
  </p>
</section>
```

- Keep one primary action at the end: `Browse opportunities`.
- Do not add a newsletter, social links or a new font.

- [ ] **Step 6: Restyle 404**

- Keep the `404` stamp, the heading, the note about saved applications and the
  archive link.
- Primary: `Browse opportunities`.
- Quiet: `Browse the archive`.
- Keep `noindex`.

- [ ] **Step 7: Add the page styles**

Add/update:
- `.archive-layout` at `>= 60rem`: `20rem minmax(0, 1fr)` with the filter
  sidebar in the first column and the feed in the second; keep the sidebar
  sticky at `top: var(--space-5)`.
- `.feed` 2 columns at `>= 60rem`.
- `.tracker-entry` card, header, meta, fields, actions.
- `.page-intro` and `.intro-slip` with the new surface/shadow tokens.
- `.method__step` with a numbered mono marker and a hairline rule, not a card
  row of three identical items.
- `.missing` with the existing stamp composition.

Do not use raw hex values. Do not add a fixed pixel container width.

- [ ] **Step 8: Run the page checks**

Run: `npm run typecheck && npm test`
Run: `npx playwright test tests/e2e/archive.spec.ts tests/e2e/tracker.spec.ts tests/e2e/meta.spec.ts tests/e2e/a11y.spec.ts`
Expected: PASS.

- [ ] **Step 9: Commit**

```bash
git add src/pages/archive.astro src/pages/my-applications.astro src/pages/about.astro src/pages/404.astro src/styles/global.css tests/e2e/archive.spec.ts tests/e2e/meta.spec.ts
git commit -m "feat: restyle archive, tracker, about, and 404"
```

---

### Task 8: Cross-page responsive, state and design-review pass

**Files:**
- Modify: `src/styles/global.css`
- Modify: `tests/e2e/design-review.spec.ts`
- Modify: `tests/e2e/home.spec.ts` (only if the copy assertions need it)
- Test: all e2e

- [ ] **Step 1: Add the responsive and state guards**

In `tests/e2e/design-review.spec.ts`:
- Keep the 360/768/1440 screenshots and the 1024 overflow check.
- Keep the one-primary guard from Task 4.
- Add a dark-mode screenshot for the listing at 360 and the home at 1440 if
  the existing dark routes do not cover the new feed. The existing dark routes
  already cover home 360, listing 1440 and about 1440; keep them.
- Add:

```ts
test('the detail page keeps the apply bar out of the content flow', async ({ page }) => {
  await page.goto('/listing/chevening-pakistan/')
  const bar = page.getByTestId('apply-bar')
  await expect(bar).toBeVisible()
  const box = await bar.boundingBox()
  expect(box?.height ?? 0).toBeGreaterThan(44)
})
```

This guards the sticky bar's tap target. It does not require a verified open
cycle; the closed cycle still renders the reason bar.

- [ ] **Step 2: Run the guard**

Run: `npx playwright test tests/e2e/design-review.spec.ts`
Expected: PASS or FAIL with the exact route/viewport. Record failures.

- [ ] **Step 3: Fix the responsive contract**

In `src/styles/global.css`, verify and add:

- `html, body { overflow-x: clip; }` only if the overflow is caused by a
  decorative element, not by a card; prefer fixing the card's `min-width: 0`
  and `overflow-wrap: anywhere`.
- Every grid child has `min-width: 0`.
- At 360px: feed cards stack; filter controls stack; the dossier is one
  column; the apply bar wraps its reason and link; no horizontal overflow.
- At 768px: the filter controls use two columns; the feed is one column; the
  dossier is one column.
- At 1024px: the feed is two columns; the archive has a sidebar; the dossier
  has a rail.
- At 1440px: the container caps the measure; the feed stays two columns; the
  dossier main column stays at or below 72ch; no dead center.
- Every new interactive element has hover, focus-visible, active and disabled
  states. `summary` elements get a visible focus ring and a 44px target.
- The apply bar and the feed card transitions are disabled under
  `prefers-reduced-motion` by the existing global rule. Do not add an
  animation that overrides it.
- Scrollbars remain themed.

- [ ] **Step 4: Run the full suite**

Run: `npm run typecheck`
Run: `npm test`
Run: `npm run build`
Run: `npm run test:e2e`
Expected: PASS.

- [ ] **Step 5: Capture the design shots**

Run: `npm run design:shots`
Expected: screenshots in `test-results/design-review/` for home, listing,
archive, my-applications, about and 404 at 360/768/1440, plus the dark-mode
shots and the 1024 overflow checks.

- [ ] **Step 6: Score the slice**

Read every screenshot. Score against `docs/design-review.md`. Fix the top
three issues before moving on. Do not present the UI as done until the score
is at least 90 with zero automatic fails.

- [ ] **Step 7: Commit**

```bash
git add src/styles/global.css tests/e2e/design-review.spec.ts tests/e2e/home.spec.ts
git commit -m "test: cover responsive states and primary actions"
```

---

### Task 9: Documentation, dead-code cleanup, and final verification

**Files:**
- Create: `docs/details-layer.md`
- Modify: `README.md`
- Modify: `src/styles/global.css` (remove dead selectors only)
- Test: full suite

**Interfaces:**
- Documents the exact contract from this plan: cycle-level `details`, value
  types, group prefixes, the date trust rule, the generic fallback, and the
  Plan 2 handoff.

- [ ] **Step 1: Write `docs/details-layer.md`**

Include:

- Why details live on the cycle.
- The JSON shape and the six value types.
- The group table and the "Additional details" fallback.
- The date rule: verified only; otherwise "Not confirmed".
- The evidence rule: every detail needs a quote and a source URL.
- How the renderer chooses a kind (`detailKind`) and how to add a new group.
- What the pipeline must produce (Plan 2): an array of details, never a raw
  unknown field; use `text` when the shape is unclear.
- A note that home cards never read `details`; only the detail page does.

- [ ] **Step 2: Link the document from `README.md`**

Add a short "Details layer" section with the link and one sentence: new
benefit facts are stored as typed details with evidence and rendered on the
detail page, not forced into the fixed home card.

- [ ] **Step 3: Remove dead CSS**

Find selectors that no longer appear in `src/`:

```bash
grep -oE '\.[a-zA-Z][a-zA-Z0-9_-]*' src/styles/global.css | sort -u > /tmp/opencode/classes.txt
while read -r cls; do
  name="${cls#.}"
  grep -rq "$name" src --include='*.astro' --include='*.ts' || echo "$cls"
done < /tmp/opencode/classes.txt
```

Review the output by hand. Remove only selectors that are clearly dead
(`.register-row*`, `.register__head`, `.guide-section` if unused, duplicate
`.dossier` rules). Do not remove a class merely because it is generated by
`tracker-page.ts` or a script; search `src/scripts/` too.

- [ ] **Step 4: Run the full verification**

Run:

```bash
npm run typecheck
npm test
npm run build
npm run test:e2e
npm run design:shots
```

Expected: all pass. The design rubric is at least 90 with zero automatic
fails.

- [ ] **Step 5: Check the trust rules by hand**

- Open a listing with an unverified deadline (Fulbright). Confirm no date and
  no `<time>` for that deadline.
- Open a listing with a closed cycle (Chevening). Confirm no Apply button.
- Open a listing with a verified open cycle (if present). Confirm exactly one
  Apply button and it points at the official URL.
- Confirm every detail row has a source link and a quote.
- Confirm the home cards do not render any `details` fields.
- Confirm the demo banner still appears in a fresh session.

- [ ] **Step 6: Commit**

```bash
git add docs/details-layer.md README.md src/styles/global.css
git commit -m "docs: document the details layer"
```

---

## Self-review

**Spec coverage**

- Fixed home card slots: Task 5.
- Detail page renders old and new fields safely: Tasks 1–3 and 6.
- New fields are added, not rejected: the `details` array plus the
  "Additional details" fallback; the schema's value vocabulary is generic, not
  a list of known facts.
- Trust rules: dates gated by `verification`; evidence required; Apply gated
  by `canApply`.
- Stitch layout, approved design language: Tasks 4–8; the "what we take /
  reject" section locks the choice.
- Every page: Tasks 5–7.
- Tests and design shots: Tasks 8–9.
- No pipeline/data edits: stated in Global constraints and File structure.

**Type consistency**

- `Detail` is defined once in `schema.ts`; `details.ts`, `DetailValue`,
  `DetailList`, `TimelineSection`, `DocumentsSection` and `DetailsSection`
  all import it.
- `DetailKind`, `groupDetails`, `detailsForGroup`, `detailKind`,
  `detailValueText` and `detailAnchorId` are named identically in every task.
- `applyReason` moves to `apply.ts` and is imported by `ApplyBar`; the local
  copy is removed.
- `Icon.astro` and `SectionCard.astro` both import `IconName` from
  `src/lib/icons.ts`; neither redeclares the union.
- `StatusPanel`, `ApplyBar`, `TimelineSection`, `DocumentsSection`,
  `StepsSection` and `DetailsSection` prop names match the listing page
  call sites.

**Review focus coverage**

1. No details → no empty section: `tests/e2e/listing.spec.ts` and the
   `DetailsSection` conditional.
2. Provisional date → no date: `tests/unit/details.test.ts`,
   `tests/unit/detail-render.test.ts`, and the `DetailValue` date branch.
3. Unknown prefix → Additional details: `tests/unit/details.test.ts` and
   `tests/unit/detail-render.test.ts`.
4. Long title at 360 → no truncation/overflow: `tests/e2e/home.spec.ts` and
   the design-review overflow checks.
5. At most one primary action: the design-review guard plus `ApplyBar`
   replacing the status-panel Apply button. A closed listing has zero and
   explains why.

**Proportion**

The plan is long because the migration touches every public page and adds a
new data contract. Code blocks are limited to the schema, the pure details
logic, the new component shells and the exact tests; the implementer writes
the CSS bodies and the page wiring from the interfaces and the spec.

---

## Execution handoff

This plan is executed natively by the primary agent, per `AGENTS.md` §12. Do
not dispatch coding subagents. The `design-review` subagent is read-only and
may run the site and take screenshots after Task 8.

Before Task 4, confirm the design-language assumption: keep the approved
warm-paper, deep-emerald, Source Serif 4 / Inter direction and take only the
layout and rhythm from Stitch. If that is not what you want, stop and rewrite
`docs/design-brief.md` first.
