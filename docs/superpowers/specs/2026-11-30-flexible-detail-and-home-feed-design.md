# Design — Flexible detail body + unified home feed + filter fixes

Date: 2026-11-30
Owner: primary agent
Status: approved (implemented in PR #21)

## 1. Intent

A scholarship detail page must show **any** fact the robot finds — seat counts,
stipends in PKR or EUR, city/district/country lists, required certificates,
timings, special eligibility — **without a code change per field and without
breaking the page**, while keeping the trust promise: nothing is presented as
confirmed fact without an official source.

The home page must list **every** scholarship in one feed (ongoing, unverified
leads, closed), each with two plain labels, filterable and sortable, in simple
English. The current "I'm currently in" filter traps the user in a study level
with no escape; that is fixed.

## 2. Goals

- A flexible, ordered **details body** on the listing page, rendered from typed
  blocks (heading / paragraph / bullets / key-values / table). New block types or
  fields render without code changes.
- Body trust model **B**: the body is shown "as reported on the official page"
  with a source link per block; only **deadline** and **apply URL** stay strictly
  verified (quote + second model). Body facts are labelled reported, not verified.
- One home feed, ordered **Active → Unverified leads → Closed**, each card with
  two labels: lifecycle (Active / Closed / Not confirmed) + trust
  (Verified / Provisional / Unverified).
- Filters/sort: search, eligible, fully funded, next 30 days, bachelor's,
  master's, verified/unverified, country, funding, deadline window.
- Remove home bloat: hero stat cards and the "Proof, not promises" section.
- Fix the study-level trap: "I'm currently in" gets a **None** option, defaults
  to None, and "Likely eligible" is inert until a stage is chosen.
- Simple English labels on cards (site-wide copy simplification is a later task).

## 3. Non-goals / anti-goals

- Not rewriting all site copy into simple English here (separate task).
- Not changing the pipeline's trust scoring or the verified/provisional rules
  for the permanent fields.
- Anti-goal: a free-form body that bypasses evidence (rejected — Approach 2/3).
- Anti-goal: stamping "Active" on an unchecked lead (lifecycle shows "Not
  confirmed" when unknown).

## 4. Approaches (chosen)

**Body storage/render — Approach 1 (chosen): typed blocks array.** New optional
`details: DetailBlock[]` on the program. Each block:
`{ type: "heading"|"paragraph"|"bullets"|"key-values"|"table", heading?, items?,
rows?, sourceUrl }`. Renderer switches on `type`; unknown types are skipped
safely. Rejected Approach 2 (markdown blob — no per-block source) and Approach 3
(per-field schema columns — the rigidity we are escaping).

**Feed composition (chosen):** single feed, active first, leads middle, closed
last; two labels per card.

## 5. The how (decided)

### 5.1 Data model (`src/lib/schema.ts`)
- Add `DETAIL_BLOCK_TYPES` and `DetailBlockSchema` (discriminated on `type`),
  `.strict()` per variant but the array is open-ended in length and the union is
  extensible by adding a variant.
- Add `details: z.array(DetailBlockSchema).default([])` to `ProgramSchema`
  (optional, defaults empty so existing data stays valid).
- Pipeline (`extract` prompt + `extract-image` prompt) may emit `details`; each
  block carries the `sourceUrl` it was reported from. Body blocks are stored
  only when their `sourceUrl` is the official page (same host gate as today).
- Merge keeps `details` like `guide`: replaced only when the new extraction
  provides a non-empty, source-backed set.

### 5.2 Listing render (`src/pages/listing/[slug].astro`)
- Keep the permanent header (title, provider, two labels, deadline, apply bar,
  key facts) exactly as trusted today.
- Below it, render `details` in order via a `DetailBlocks.astro` component:
  heading → `<h3>`, paragraph → `<p>`, bullets → `<ul>`, key-values → `<dl>`,
  table → responsive `<table>` (scrolls with affordance on mobile).
- A small caption above the body: "Reported on the official page" + source link.
  Body facts are never given the Verified badge.

### 5.3 Home feed (`src/pages/index.astro` + `ListingCard.astro`)
- Build entries from **all** programs + leads, not `activePrograms` only.
- Sort groups: active (by deadline), leads, closed. Render one list.
- `ListingCard` shows two badges: lifecycle (Active green / Closed red / Not
  confirmed grey) + trust (Verified / Provisional / Unverified).
- Remove `.hero__stats` and the `.proof` section from the home.

### 5.4 Filters (`src/lib/filters.ts`, `FilterBar.astro`, `src/scripts/home.ts`)
- `FilterState.currentLevel` becomes `StudyLevel | "none"`, default `"none"`.
- `FilterBar` "I'm currently in" select gains a first `<option value="none">None</option>`, selected by default.
- `eligibleOnly` filter is ignored when `currentLevel === "none"` (no trap).
- Add trust filter (verified/unverified) and keep funding/deadline/level/sort.
- Status filter offers All / Active / Unverified / Closed (maps to the three groups).

## 6. Trust rules that must hold
- Body blocks show a source link and "reported" caption; no Verified badge on body.
- Deadline/apply keep the existing strict verification; unverified deadline is
  never a date; Apply only when verified + open + official host.
- A lead never shows a deadline as a date and never shows Apply.

## 7. Verification
- typecheck, 320+ unit (add schema + filter + render tests), eval, build, e2e.
- New e2e: a program with `details` renders every block type; a lead card shows
  Unverified + no Apply; "I'm currently in = None" + Eligible does not empty the list.
- design:shots at 360/768/1440; score against design-review rubric.

## 8. Decisions (builder calls)
- **Body trust (#1):** body blocks show "Reported on the official page" + source
  link, and never carry the Verified badge. Only deadline/apply keep strict
  Verified. Rationale: the Verified badge must stay scarce and meaningful;
  diluting it onto every body block would weaken the one signal students trust.
- **Home bloat (#2):** remove hero stat cards, the "Proof, not promises" section,
  and the method link from the home. Footer is a later task (real footer: who
  built it, GitHub/social links, copyright, one-line why-it-exists, minimal).
- **Body placement (#3):** the flexible `details` body renders **below** the
  trusted header + key-facts row. Nothing is promoted into key facts (those stay
  the permanent, verified fields only).

## 9. Left to the builder
- Exact block styling within existing tokens (no raw hex).
- Key-values render as a two-column `<dl>` that stacks on mobile.
- Final simple-English wording for the "reported on the official page" caption.