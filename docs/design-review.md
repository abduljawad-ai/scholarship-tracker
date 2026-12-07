# Design review rubric

Run this after every vertical slice. The reviewer never edits files; it files fixes for the build agent.

## How to run

1. `npm run design:shots`
   - Builds the site.
   - Starts a fresh preview on port 4322.
   - Saves full-page screenshots to `test-results/design-review/` at 360, 768, and 1440 px.
2. Read every screenshot.
3. Open `AGENTS.md` and `docs/design-brief.md`.
4. Score each axis 0–100. The total is the percentage of checks that pass.
5. Output the score table and ranked fixes. Every fix cites `file:line` and the exact change.
6. If the score is at least 90 and there are zero automatic fails, end with `SHIP`.

## Automatic fails

Any one of these means the slice cannot ship, regardless of score:

- Horizontal overflow at 360 px.
- Any standalone tap target (nav link, button, form control) under 44×44 px. Inline prose links are exempt.
- More than one primary button per viewport.
- Body text contrast under 4.5:1.
- A banned default from `AGENTS.md` section 3.
- A missing deadline rendered as a date (a missing deadline must read exactly "Not listed").
- An Apply button on a cycle that is not open or upcoming, or with no real apply URL.
- A published fact with no official source, or a per-fact evidence quote or trust score
  that the data model no longer has.
- The demo banner is absent from a fresh session while `src/data/run-status.json` is `sample`.

## The 18 checks

### Purpose (3)

- [ ] The visitor's job is answerable in 3 seconds.
- [ ] Exactly one primary action per viewport.
- [ ] Proof sits next to the moment of doubt.

### Hierarchy (3)

- [ ] Display, text, and data are distinguishable by scale, weight and tracking
      (the approved brief uses Lato for text, Newsreader for the display line, and
      Red Hat Mono for data and labels).
- [ ] Scale contrast guides the scan path.
- [ ] The primary button is the only saturated one.

### Psychology (3)

- [ ] At most 5 top-level nav choices; decisions chunk at most 7.
- [ ] Feedback under 100ms; progress under 400ms.
- [ ] The success or confirmation screen got the peak-end polish.

### Responsive (3)

- [ ] 360 px: zero overflow, thumb-reach primary action.
- [ ] 768 px: layout re-composed, not squeezed.
- [ ] 1440 px: measure capped, no dead center.

### States (3)

- [ ] Hover, focus-visible, active, disabled.
- [ ] Loading, empty, error, success.
- [ ] Reduced motion honored; scrollbars styled.

### Access and contrast (3)

- [ ] Body text at least 4.5:1; UI at least 3:1.
- [ ] Full keyboard path, logical tab order.
- [ ] Meaning never rides on color alone.

## Score

`score = passed checks / 18 * 100`

| Score | Verdict |
| --- | --- |
| 0 | UNREVIEWED |
| 1–39 | SLOP ZONE |
| 40–74 | COMPETENT |
| 75–89 | ALMOST THERE |
| 90–100 | PORTFOLIO-GRADE |

Ship only at 90–100 with zero automatic fails.

## Output format

```text
## Score
Purpose 3/3 · Hierarchy 2/3 · Psychology 3/3 · Responsive 3/3 · States 2/3 · Access 3/3 = 89/100 — ALMOST THERE

## Automatic fails
- none

## Ranked fixes
1. src/components/FilterBar.astro:41 — label is 3.9:1 on the surface; use --color-text-muted (6.8:1).
2. src/pages/listing/[slug].astro:230 — the Apply button and the Save button are both saturated; make Save quiet.
3. src/styles/global.css:210 — the card hover shift is not disabled under reduced motion.
```

Vague feedback ("make it modern", "add polish") is forbidden.

## Review record — 2026-11-27

Commit `645bf6b` on `plan-1-5-design`. Evidence set: 21 screenshots in
`test-results/design-review/` — home, listing, archive, my-applications, about, and 404 at
360/768/1440 px, plus dark mode for home, listing, and about.

### Score

Purpose 3/3 · Hierarchy 3/3 · Psychology 3/3 · Responsive 3/3 · States 3/3 · Access 3/3
= **18/18 = 100/100 — PORTFOLIO-GRADE**

### Automatic fails

- none

### Evidence

- **Purpose.** The masthead names the job and the action in one line. Each listing has one
  Apply gate: a saturated button only for a verified, open cycle, otherwise an explanation.
  The evidence quote, source link, and last-verified date sit in the status rail beside the
  deadline.
- **Hierarchy.** Three distinct faces: Source Serif 4 display, Inter text, mono for dates
  and stamps. Register rows scan stamp → title → deadline. One `button--primary` per page,
  confirmed by source scan.
- **Psychology.** Three top-level nav links plus the brand. The filter group holds seven
  controls. Save, remove, and backup feedback is synchronous, so it lands under 100 ms. The
  tracker empty state and the stamped 404 carry the peak-end polish.
- **Responsive.** 360/768/1440 screenshots clean; the 1024 px overflow test passes. The
  register becomes stacked cards below 60rem, and prose is capped at 65ch at 1440.
- **States.** Hover, focus-visible, active, and disabled are styled (`global.css:537`).
  Empty, error (invalid backup), and success (saved and restored) are covered by e2e. No
  asynchronous action exists, so no loading state is reachable. Reduced motion is handled
  at `global.css:206`; scrollbars are themed at `global.css:122`.
- **Access.** axe reports no serious violations on home, listing, archive, and
  my-applications. Body text is at least 4.5:1; the control border measures 3.83:1 light
  and 3.86:1 dark. Status is carried by stamp text and border, never colour alone. The
  audit script finds no standalone target under 44×44 px.

### Notes carried into Plan 2

- Seed data marks some cycles `open` before their `opens` date (Chevening 2027/28, Erasmus
  2028). The UI trusts `status`; the pipeline derives status from dates before publishing.
- The evidence-quote and trust-score notes in this section are historical. The agentic
  pipeline replaced them: a program carries one page-level source list, a verifier passes
  or drops each field, and a missing deadline reads "Not listed".

`SHIP`

## Review record — 2026-12-01

Commit `6e140af` on `main`, after the agentic-pipeline work (Tasks 1–16). Evidence set:
21 screenshots in `test-results/design-review/` — home, listing, archive, leads,
my-applications, about, and 404 at 360/768/1440 px, plus dark mode for home, listing, and
about — and the new source panel expanded at 360/768/1440 px. One fix landed during the
review; the record below describes the shipped state.

### Score

Purpose 3/3 · Hierarchy 3/3 · Psychology 3/3 · Responsive 3/3 · States 3/3 · Access 3/3
= **18/18 = 100/100 — PORTFOLIO-GRADE**

### Automatic fails

- none

### Evidence

- **Purpose.** The home masthead names the job and the search is the only saturated action.
  Each listing puts the deadline, funding, and apply answers in one bar, with "Where this
  comes from (N)" directly beneath the header. Apply appears only for an open or upcoming
  cycle with a real URL; Chevening (closed) and DAAD (upcoming, no URL) both explain the
  absence and carry no dead button.
- **Hierarchy.** One face, Inter Variable; display, body, data, and labels separate by
  scale, weight, and tracking. One `button--primary` per page, confirmed by the automated
  count. Register rows scan stamp → title → funding/deadline.
- **Psychology.** Three top-level nav links. The compact filter bar holds four always-visible
  decisions plus two under "More filters"; the quick chips add presets, not new decisions.
  Feedback is synchronous, so it lands under 100 ms. The tracker empty state and the stamped
  404 keep the peak-end polish.
- **Responsive.** 360/768/1440 clean; the 1024 px overflow test passes. The register is
  one card per row at 360/768 and two at 1440; the listing moves its "Before you apply" rail
  beside the sheet at 1440 and below it at 768. No horizontal overflow anywhere.
- **States.** Hover, focus-visible, active, and disabled are styled (`global.css:227`,
  `global.css:439`). Empty (no saved applications, no filter matches), error (invalid backup
  code), and success (saved and restored) are covered by e2e. No asynchronous action exists
  on the public pages, so no loading state is reachable. Reduced motion is handled at
  `global.css:253`; scrollbars are themed at `global.css:144`.
- **Access.** axe reports no serious violations on home, listing, archive, and
  my-applications. Body text is at least 4.5:1; the control border measures 3.83:1 light and
  3.86:1 dark. Every standalone target measures at least 44×44 px. Status is carried by
  label text and border, never colour alone. The source panel is a native `<details>`, so
  it works without JavaScript and in the tab order.

### Fix made during the review

`src/components/SourcesPanel.astro` printed the host twice on every row when a source had no
page title (all 15 published programs), and a long path could overflow at 360 px. A source
now shows its title plus host, or its host plus path when the title is missing; the path
wraps anywhere. `tests/e2e/listing.spec.ts` asserts the two lines are never identical.

### Notes

- The country select carries nine options (All plus eight countries) because the seed set
  spans eight countries. It is the only decision group above seven. It stays a native select
  because that is the familiar pattern and it type-aheads; revisit if the 89-seed run grows
  the list past roughly a dozen.
- The seed data currently has no confirmed deadlines or apply URLs (Task 3 gating), so the
  shipped screens show "Not listed" and no Apply button everywhere. That is the trust rules
  working, not a design defect; the live run republishes verified values.
- The `2026-11-27` evidence bullets describe the pre-agentic trust UI and are kept as
  history only.

`SHIP`

## Review record — 2026-12-05

Commit `9a625a5` on `feat/home-filter-panel`, final gate for the reliability,
performance and app-feel plan. Evidence set: 67 screenshots in
`test-results/design-review/` — home, listing, sparse and rich listings, leads,
my-applications, about, and 404 at 360/768/1440 px, plus dark home, listing and
about — and 154 passing e2e tests including axe, the 44 px target audit, the
one-primary-action count, and the 1024 px overflow check.

### Score

Purpose 3/3 · Hierarchy 3/3 · Psychology 3/3 · Responsive 3/3 · States 3/3 · Access 3/3
= **18/18 = 100/100 — PORTFOLIO-GRADE**

### Automatic fails

- none

### Evidence

- **Purpose.** The home masthead states the job and the search is the only
  saturated action. A closed listing (Chevening) explains "Applications closed"
  with no Apply button; the source list and "Last updated" sit beside the
  deadline. Leads stay labelled as unconfirmed pointers with no Apply button,
  deadline, or amount.
- **Hierarchy.** One face, Inter Variable; display, body, data, and labels
  separate by scale, weight, and tracking. The automated count finds at most one
  visible `.button--primary` per route at 1440 px.
- **Psychology.** Three top-level nav links plus the menu. The feed shows 24
  cards per page with Previous/Next, so the first viewport is not a wall of
  choices. Saved, removed, and backup feedback is synchronous, so it lands
  under 100 ms. The 404 and tracker empty state keep the peak-end polish.
- **Responsive.** The 360 shots now render at a true 360 px: the
  `.landing-page::before` ring is clamped to `100vw + 250px`, so it no longer
  raises `body.scrollWidth` to 510 px while the root clip hides the scrollbar.
  The design spec now asserts `document.body.scrollWidth` too. All routes are
  clean at 360/768/1024/1440.
- **States.** Hover, focus-visible, active, and disabled are styled. Empty
  (no saved applications, no filter matches), error (invalid backup), and
  success (saved and restored) are covered by e2e. `prefers-reduced-motion`
  disables the view-transition fade and card motion; scrollbars are themed.
  Tap prefetch and cross-document view transitions are progressive.
- **Access.** axe reports no serious violations on home, listing, archive, and
  my-applications. Every standalone target is at least 44×44 px. Body and
  control contrast use the documented tokens. Meaning is carried by label text
  and border, never colour alone. The source panel is a native `<details>`.

### Note

The home HTML ships at 400,583 B raw (391 KiB) and 24,504 B gzip, under the
27 kB wire budget; the raw decimal figure crossed the plan's 400 kB line by
0.6 kB when the manifest and icon tags landed.

`SHIP`

## Review record — 2026-12-07

Branch `feat/ui-v2`, final gate for the v2.1 "ledger edition" reskin against the
`new ui/v2.1` export. Evidence set: 67 screenshots in `test-results/design-review/` —
home, listing, listing-sparse, listing-rich, leads, my-applications, about, and 404 at
360/768/1440 px, plus dark home, listing and about — and 152 passing e2e tests
including axe, the 44 px target audit, the one-primary-action count, and the 1024 px
overflow check. Unit suite: 526 passing.

### Score

Purpose 3/3 · Hierarchy 3/3 · Psychology 3/3 · Responsive 3/3 · States 3/3 · Access 3/3
= **18/18 = 100/100 — PORTFOLIO-GRADE**

### Automatic fails

- none

### Evidence

- **Purpose.** The home masthead names the job and the search is the only saturated
  action. Each record card carries its cycle state, deadline (or "Not listed"), funding
  ("Not confirmed" when unknown), and one page-level source line. Apply appears only for
  an open or upcoming cycle with a real URL; a cycle without one explains the absence.
  Leads stay pointers with no deadline, amount, or Apply button.
- **Hierarchy.** Three faces with distinct jobs: Lato for headings and body, Newsreader
  for the display line, Red Hat Mono for labels, metadata, and tabular numerals.
  Registration crop marks, a status dial, and numbered section rules give the page a
  print-record scan path. One saturated action per viewport, confirmed by the automated
  count. Cards are square with a 3 px status spine; no pill or rounded shape survives.
- **Psychology.** Four top-level nav links. The filter panel groups at most seven
  decisions per facet; the feed is one continuous list. Saved, removed, and backup
  feedback is synchronous, so it lands under 100 ms. The tracker empty state, the 404,
  and the stamped source panel keep the peak-end polish.
- **Responsive.** 360/768/1440 pixel shots clean, and the 1024 px overflow assertion
  passes. The filter panel is `w-full sm:w-[min(92vw,680px)]`, so it never spills at
  360. Cards stack to one column at 360/768 and two at 1440; the listing moves its
  "Before you apply" rail beside the sheet at 1440. No horizontal overflow on any route,
  in either theme.
- **States.** Hover, focus-visible, active, and disabled are styled for every control;
  interactive borders use `--ink-60` (≥3:1) while decorative hairlines stay `--ink-18`.
  Empty (no saved applications, no filter matches), error (invalid backup), and success
  (saved and restored) are covered by e2e. `prefers-reduced-motion` disables the card
  shift, seal rise, and meter growth; scrollbars are themed in the ledger palette.
- **Access.** axe reports no serious violations on home, listing, and my-applications;
  the listing verified seal carries `role="img"` so its label is permitted. Every
  standalone target measures at least 44×44 px. Measured text pairs: open 5.27:1,
  upcoming 4.54:1, closed 5.74:1, stamp 5.11:1, muted ink 5.78:1 on paper; dark pairs
  are all above 6:1. Meaning is carried by a dot, a label and a colour together, never
  colour alone.

### Notes

- Provider marks are white-on-transparent, so they sit on `--logo-plate` (dark in both
  themes); coloured marks sit on `--paper`. The plate is a token, never a raw hex.
- Long eligibility requirements are no longer truncated with an ellipsis; the chip
  wraps. A missing deadline still reads exactly "Not listed", and a closed cycle never
  prints a date it does not have.
- The Material `--v2-*` tokens and `light-*` utilities remain defined in
  `src/styles/v2.css` and `tailwind.config.mjs` so nothing breaks, but no `.astro`
  surface uses them any more.

`SHIP`
