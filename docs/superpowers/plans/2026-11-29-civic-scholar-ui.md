# UI migration — Civic Scholar

> **Status:** approved by the operator on 2026-11-29.
> **Supersedes:** `2026-11-28-ui-migration.md` (that plan kept the warm-paper /
> Source Serif direction and used Stitch for layout only; the operator has since
> chosen the Stitch design itself).

**Goal:** Rebuild the public site's visual layer so it matches
`new ui/stitch_scholarship_tracker_ui_redesign` exactly — parchment surfaces,
Inter-only typography, emerald accents, status tokens, pill chips, countdown
pills, the card feed, the filter register, the dossier and the sticky apply bar —
while every existing option, button, filter, trust rule and test keeps working.

**Not in scope:** new data, new pages, new facts, the pipeline, the tracker
storage shape, accounts, notifications, a bottom navigation, a second icon font,
or any copy taken from the mockups (the mockups invent programs, quotas, dates
and money).

**Source of truth:** `new ui/stitch_scholarship_tracker_ui_redesign/`
- `civic_scholar/DESIGN.md` — light palette, type scale, radii, components.
- `civic_scholar_dark_mode/DESIGN.md` — dark palette.
- `scholarship_tracker_desktop_web_feed_premium_polish_1/screen.png` — the
  reference render. This is the target.
- `scholarship_tracker_mobile_feed_premium_polish_1/2`,
  `scholarship_detail_*` — mobile and detail compositions.
- `clean_realistic_mortarboard_logo/screen.png` — the brand mark.

`new ui/` is read-only. It is never committed or edited.

---

## The one rule that decides every judgement call

**Adopt the mockup's composition, components and spacing. Keep this site's
options, labels, data and trust rules.** Where the mockup shows a control we do
not have (a "Verified gazette" toggle, a domicile quota list, an eligibility
self-audit), the slot stays but is filled with the control we do have — never
with an invented one. Where the mockup shows a fact we do not publish (seat
quotas, PKR totals, "88 days left" on an unverified deadline, provider logos),
the slot is filled with a real published fact or removed.

## Deliberate deviations from the mockup

These are required by `AGENTS.md` §5 and §7, which are non-negotiable, and they
are the only places the render differs from `screen.png`:

1. **One saturated action per viewport.** In the mockup every card carries a
   filled emerald "View details" button. Here the card CTA keeps the mockup's
   full width, height and radius but uses the emerald *secondary* treatment
   (soft emerald surface, emerald text, 1px emerald border). The solid emerald
   fill is reserved for the page's single primary action: `Find scholarships`
   on home, `Apply` on a listing, `Browse current scholarships` on archive,
   `Browse scholarships` on about/404, `Export backup` (or `Browse
   scholarships` when empty) on My Applications. Active filter pills use the
   tint, not the fill, for the same reason.
2. **Body prose stays 16px.** The mockup sets body copy at 13–14px. Labels,
   badges, chips and metadata use the mockup's 11–13px sizes; paragraphs and
   card titles stay at 16px and 17px so the site keeps `AGENTS.md` §4.
3. **No Material Symbols, no webfont request.** Icons are the inline SVG set
   already in the components, extended with the handful the new layout needs
   (search, sliders, calendar, bookmark, check, arrow, external link, share,
   download). One self-hosted Inter Variable, as today.
4. **No fixed header.** The mockup pins the header and adds a fixed bottom bar
   on mobile. Here the header is static (it scrolls away) and the apply bar is
   `position: sticky` inside each cycle panel, so a page with several cycles
   never shows the wrong cycle's Apply button.
5. **Countdown pills only from a verified date.** A provisional or missing
   deadline keeps "Not confirmed" / "Not listed" and never gets a day count.

## What must survive, verbatim

- `data-testid`: `listing-card`, `card-<programId>`, `results-count`,
  `eligible-note`, `empty-state`, `clear-filters`, `pagination`,
  `prev-page`, `next-page`, `page-status`, `freshness-banner`,
  `closed-badge`, `tracker-empty`, `tracker-entry`, `tracker-status`,
  `tracker-note`, `tracker-remove`, `export-tracker`, `export-code`,
  `import-code`, `import-tracker`, `import-error`, `import-success`.
- Form labels: `Search`, `Study level`, `I'm currently in`, `Country`,
  `Funding`, `Deadline`, `Eligible only`, `Sort by` — all bound with `for`.
- Copy asserted by tests: `How to apply`, `Documents`, `Last verified`,
  `Applications are closed for this cycle`, `Apply link not verified — check
  official page`, `No application link listed — check official page`,
  `Deadline not confirmed`, `Not confirmed`, `Not listed`, `Check official
  page`, `Likely eligible`, `Funding unconfirmed`, `View official page (closed
  cycle)`, `Closed`, `Browse scholarships`, `Skip to main content`.
- Behaviour: URL-synced filters, pagination, sort, current-level → next-stage
  mapping, saved level in `localStorage`, tracker save/status/note/remove,
  export/import, share link per cycle panel, cycle tabs, theme toggle,
  freshness banner dismissal, skip link, no-JS reading.

## Files

**Tokens and shell**
- `src/styles/global.css` — palette, type, radii, shadows, status tokens; every
  component class. Rewritten section by section; token names kept.
- `src/layouts/BaseLayout.astro` — `theme-color`, `has-js` flag.
- `src/components/Header.astro`, `Footer.astro`, `FreshnessBanner.astro`.

**Home**
- `src/pages/index.astro`, `src/components/ListingCard.astro`,
  `src/components/FilterBar.astro`, `src/components/EmptyState.astro`,
  `src/components/Pagination.astro`, `src/scripts/home.ts`,
  `src/lib/filters.ts` (index gains `lastChecked` + `sourceCount`).

**Listing**
- `src/pages/listing/[slug].astro`, `src/lib/apply.ts` (`applyReason`),
  new `src/components/Icon.astro`, `src/lib/icons.ts`,
  `src/components/StatusPanel.astro`, `src/components/ApplyBar.astro`,
  `src/components/SectionCard.astro`, `src/components/TimelineSection.astro`,
  `src/components/DocumentsSection.astro`, `src/components/StepsSection.astro`.
  `GuideSection.astro` is deleted once nothing imports it.

**Other pages**
- `src/pages/archive.astro`, `src/pages/my-applications.astro`,
  `src/pages/about.astro`, `src/pages/404.astro`.

**Docs and assets**
- `docs/design-brief.md` — art direction, palette, type updated to Civic
  Scholar. JOB / AUDIENCE / ONE ACTION / PROOF are unchanged.
- `docs/design-direction.md` — new measured contrast table.
- `public/brand/mortarboard.png` — the provided logo mark.
- `package.json` — drop `@fontsource-variable/source-serif-4`.

**Tests**
- `tests/e2e/design-review.spec.ts` — add the one-primary-action guard.
- `tests/e2e/home.spec.ts`, `archive.spec.ts`, `listing.spec.ts` — only where a
  selector legitimately moves; no assertion is weakened.

---

## Task 0 — Brief gate and tokens

- [x] Update `docs/design-brief.md` §3, §7–§11 to the Civic Scholar direction.
- [x] Update `docs/design-direction.md` with the new palette and measured
      ratios. Every pair used for text must clear 4.5:1; borders 3:1.
- [x] Rewrite the `:root` block of `global.css`:

| Token | Light | Dark |
| --- | --- | --- |
| `--color-bg` | `#fbfaf7` | `#0f131c` |
| `--color-surface` | `#ffffff` | `#111827` |
| `--color-surface-alt` | `#f3f4f1` | `#162032` |
| `--color-text` | `#0f172a` | `#f1f5f9` |
| `--color-text-muted` | `#475569` | `#94a3b8` |
| `--color-accent` | `#064e3b` | `#4edea3` |
| `--color-accent-strong` | `#047857` | `#10b981` |
| `--color-accent-soft` | `#ecfdf5` | `#064e3b` |
| `--color-accent-contrast` | `#ffffff` | `#042f1f` |
| `--color-border` | `#e5e7eb` | `#1e293b` |
| `--color-control-border` | `#cbd5e1` | `#334155` |
| `--color-focus-ring` | `#047857` | `#4edea3` |

New status tokens (light / dark): `--color-verified-surface` `#ecfdf5` /
`#064e3b`, `--color-verified-text` `#065f46` / `#a7f3d0`,
`--color-verified-border` `#a7f3d0` / `#10b981`;
`--color-provisional-surface` `#fffbeb` / `#451a03`,
`--color-provisional-text` `#92400e` / `#fbbf24`,
`--color-provisional-border` `#fde68a` / `#92400e`;
`--color-unverified-surface` `#f1f5f9` / `#1e293b`,
`--color-unverified-text` `#475569` / `#cbd5e1`,
`--color-unverified-border` `#cbd5e1` / `#334155`;
`--color-urgent-surface` `#fef2f2` / `#4c0519`,
`--color-urgent-text` `#991b1b` / `#fda4af`;
`--color-funding-surface` `#e0f2fe` / `#0c4a6e`,
`--color-funding-text` `#0369a1` / `#7dd3fc`.

- [x] Type: `--font-heading` becomes the Inter stack. Drop the Source Serif
      import. Scale: xs 11px, sm 13px, base 16px, lg 17px, xl 20px, 2xl 24px,
      3xl 30px, 4xl 36px, 5xl 44px.
- [x] Radii: small 8px, medium 12px, large 16px, pill 999px.
- [x] Shadows: `--shadow-card` `0 1px 3px rgb(15 23 42 / 0.06), 0 1px 2px
      rgb(15 23 42 / 0.04)`; `--shadow-raised` `0 4px 16px rgb(15 23 42 /
      0.12)`.
- [x] `html` gets `scrollbar-color` from the new tokens; keep the styled
      scrollbars.

## Task 1 — Shell

- [x] **Header.** White surface, 1px bottom border, 64px tall, container
      max-width 1400px. Brand: 36px rounded-12 logo tile with
      `public/brand/mortarboard.png`, wordmark 16px/700, and a
      `CIVIC DATA · VERIFIED` micro-pill under it. Nav: `Explore`, `Archive`,
      `My Applications`, `About`; the current one is a soft emerald pill with
      emerald text. Theme toggle stays, 44×44.
- [x] **Footer.** Two rows: brand line + `Official sources only · No account ·
      No tracking`; then the disclaimer and `Report an issue or correction`.
- [x] **Freshness banner.** Slim strip under the header, verified-surface when
      `live`/fresh, provisional-surface when stale, unverified-surface when
      `sample`. Same element, attributes, text and dismiss behaviour.
- [x] `BaseLayout`: `theme-color` `#fbfaf7`; head script also sets
      `document.documentElement.classList.add('has-js')`.

## Task 2 — Home

- [x] **Hero.** Eyebrow pill (`Verified student benefits · Sindh & Pakistan`),
      h1 `Find a scholarship you can actually apply for.`, lede, and two real
      stat cards: verified listings count, and the next verified deadline (or
      `Not confirmed yet`).
- [x] **Search band.** Big search input with icon and a `Find scholarships`
      primary button (the page's one saturated action; it focuses the results
      and scrolls to them). Sort select and the grid/list toggle on the same
      row.
- [x] **Quick ribbon.** `All`, `Likely eligible`, `Fully funded`, `Next 30
      days`, `Matric & Intermediate`, `Bachelor's`, `Master's` — each sets the
      existing filter state. Hidden without JS.
- [x] **Filter register** (`FilterBar.astro`). Grouped card: `Search`,
      `Target study level` (pills), `Current student stage` (select),
      `Destination country` (select), `Funding package` (radios), `Deadline
      horizon` (radios), `Eligible only` (toggle). Sticky at ≥64rem. Below
      64rem the `Filters` button (with an active count) toggles it; without JS
      the panel is always visible.
- [x] **Toolbar.** `Showing N of M programmes`, active-filter chips with
      remove buttons and `Reset`, all driven by `home.ts`.
- [x] **Card** (`ListingCard.astro`). Trust badge + countdown pill on the top
      row; provider tile, provider name, title; level/funding/country chips;
      a real `Checked <date> · N official sources` line; divider; deadline
      block and the soft-emerald `View details` CTA. Archived cards show
      `Closed cycle` and the official-page link.
- [x] **Proof section** keeps the real evidence quote and the three labels,
      restyled as a surface card with the quote as a bordered clipping.
- [x] `home.ts`: add ribbon, chips, view toggle, filter-panel toggle, plural
      copy (`programme`/`programmes`), keep every existing behaviour.

## Task 3 — Listing dossier

- [x] **Header card**: breadcrumb, trust pill, cycle pill, deadline pill,
      provider eyebrow, h1, provider line, benefit chips, and the action row
      (`Apply` when `canApply`, otherwise the reason text; `Visit official
      page`; save; share).
- [x] **Layout**: main column + right rail at ≥64rem. Main: `Key dates`,
      `Eligibility`, `Funding`, `Documents`, `How to apply`, `Official
      sources`, `Evidence quotes`, share/report. Rail: `Verification record`
      (cycle status, deadline, apply-link and funding labels, last checked,
      source count, tracker), `Key facts`, `Official sources`.
- [x] **Apply bar**: sticky at the bottom of each cycle panel, `Apply for
      <label> on the official portal` when allowed, else the reason. One
      saturated action per viewport.
- [x] `applyReason` moves to `src/lib/apply.ts` with the same messages.
- [x] Delete `GuideSection.astro`; its sections become
      `TimelineSection`, `DocumentsSection`, `StepsSection`.
- [x] Keep the cycle tabs, `data-cycle-panel`, the per-panel share link and
      every "not confirmed" branch.

## Task 4 — Archive, My Applications, About, 404

- [x] Archive: same shell and feed as home, `Closed cycle` badges, official
      link, `Browse current scholarships` as the primary.
- [x] My Applications: intro card, saved entries as surface cards with status
      select, note field, remove; export/import panel; primary is `Export
      backup` when populated and `Browse scholarships` when empty.
- [x] About: editorial method sections with numbered emerald markers, the
      real evidence quote, one primary `Browse scholarships`.
- [x] 404: parchment card, big `404` mark, `Browse scholarships` primary,
      `Browse the archive` quiet.
- [x] Style `.tracker-entry` and the export/import panel from CSS only —
      `tracker-page.ts` class names are unchanged.

## Task 5 — Verification

- [x] `npm run typecheck`, `npm test`, `npm run build`.
- [x] `npm run test:e2e` (kill any stale preview on 4322 first).
- [x] `npm run design:shots`; read every screenshot at 360/768/1440 plus dark.
- [x] Score against `docs/design-review.md`; fix the top three issues.
- [x] Add to `design-review.spec.ts`: at most one visible
      `.button--primary` per route (and exactly one on every route except the
      closed listing, where zero is correct).
- [x] Confirm: no horizontal overflow, every standalone target ≥44px, AA
      contrast, reduced motion honoured, one saturated action, no unverified
      date, no Apply without `canApply`.

## As built — where the plan met reality

Every task above shipped. These are the points where the plan's wording was
too loose and the implementation chose the stricter reading.

1. **The card CTA is `button--soft`, not `button--primary`.** The mockup's card
   button is a filled emerald pill; §5 of `AGENTS.md` allows one saturated
   action per viewport, so the card keeps the shape and drops the fill. A test
   now enforces it: at most one visible `.button--primary` per route at 1440,
   and exactly one on every route except the closed listing (zero there).
2. **The quick ribbon is six chips, not seven.** `All`, `Likely eligible`,
   `Fully funded`, `Next 30 days`, `Bachelor's`, `Master's`. The planned
   `Matric & Intermediate` chip would have made seven options and broken
   Hick's limit once the ribbon sat next to the filter groups.
3. **Apply lives only in the sticky bar.** The header card's action row shows
   `applyReason(cycle)` and no button, so a listing never presents two Apply
   affordances. `StatusPanel` does the same in the rail.
4. **The rail holds the verification record only.** `Key facts` and `Official
   sources` stay in the main column; duplicating them in the rail broke
   Gestalt proximity and doubled the page length.
5. **Mobile nav is a scrollable strip, not a hamburger.** A menu would hide
   destinations behind a tap; four links fit at 360 with tighter padding and
   every destination stays visible and keyboard-reachable.
6. **The archive's sort control moved out of the filter card** into an
   `.archive-toolbar` above the feed, next to the results bar. The filter card
   is the register; sort is a view control, not a filter.
7. **A closed cycle shows no deadline pill** in the listing header, and its
   `Key dates` deadline reads `Applications closed` when the date is null.
   A closed cycle with no recorded date is a status, not a missing fact.
8. **Archived cards drop the countdown pill** so they do not repeat
   `Not listed` under a `Closed` badge.
9. **`.filter-toggle` needs `.has-js .filter-toggle { display: none }`** at
   ≥64rem; the bare selector loses to the JS-enabling rule.
10. **The `has-js` class is set in the head script**, before paint, so the
    mobile filter panel is never hidden for a reader without JS.
11. **The filter register is not sticky at ≥64rem.** It measures 1,351 px on
    home and 994 px on archive; a sticky box that tall needs an inner scroll
    that hides the deadline and eligibility groups behind a card edge. It now
    scrolls with the page, so every control stays visible and reachable. The
    listing's verification rail is 476 px, still fits a laptop viewport, and
    stays sticky.
12. **Archive cards read the closed cycle, not the live one.** `toIndexEntry`
    used `nextCycle`, which is undefined for an archived program, so every
    archive card printed "No official source recorded" while the page it
    linked to cited a source. It now falls back to `latestClosedCycle`, and
    eligibility is still computed only for a cycle someone can apply to.
13. **The countdown pill is drawn only for a verified date.** A provisional or
    missing deadline already says "Not confirmed" / "Not listed" in the card's
    deadline block; the pill repeated it a second time.

### Verification (2026-11-29)

- `npm run typecheck` — 0 errors, 0 warnings, 0 hints.
- `npm test` — 257 tests, 26 files.
- `npm run build` — 14 pages.
- `npm run test:e2e` — 91 passed, 1 skipped.
- `npm run design:shots` — 51 passed; every shot at 360/768/1440 read, plus
  dark at 360 and 1440.
- Fixes applied after reading the shots: `StatusPanel` flex-basis gap,
  `.feed-card__deadline-note` display, `.filter-toggle` leak onto desktop,
  pill-radio hit area (`inset: -1px`), 40px view-toggle button, 44px hit areas
  on inline card/source/figcaption links, hero stat-card type scale, mobile
  card action stacking, mobile nav padding, `.trust-caveat` measure.
- Design review round 2 (89/100, no automatic fails) filed six fixes; all six
  shipped: the archive source line (item 12), the sticky footer
  (`body` is a flex column, `.site-main` grows), the clipped filter register
  (item 11), the duplicated deadline word (item 13), the dark trust caveat
  (surface-alt instead of a stack of amber slabs), and the archive sort note
  (now adjacent to the select). The 404 block is centred in the leftover
  height so the footer does not float.
- Re-run after those fixes: typecheck 0/0/0, 257 unit tests, 14-page build,
  91 e2e passed, 51 design shots.
- Design review round 3 scored the re-captured shots **18/18 = 100/100,
  PORTFOLIO-GRADE, zero automatic fails, SHIP**. Its three remaining nits
  shipped in `fix(ui): keep the caveat edge, centre the empty file, cue the
  ribbon`: the caveat rule now uses `--color-provisional-text` (6.4:1 light,
  9.8:1 dark instead of 1.1:1), the tracker empty state is capped at 44rem and
  centred, and the quick ribbon fades its right edge below 64rem so the
  clipped chip reads as scrollable.

## Commit plan

1. `docs: adopt the civic scholar design brief`
2. `feat(ui): civic scholar tokens and site shell`
3. `feat(ui): rebuild the home feed as a civic register`
4. `feat(ui): rebuild the listing dossier`
5. `feat(ui): restyle archive, tracker, about and 404`
6. `test(ui): guard the primary action and refresh the design shots`
