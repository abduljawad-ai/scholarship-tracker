# Design brief — Scholarship Tracker

Last updated: 2026-12-15
Owner: design-lead
Status: approved for the public site
Design direction: the published hybrid UI (warm off-white canvas, white cards with
rounded corners, emerald action) is the only UI. It is what every live page renders and
what `src/styles/v2.css` implements.

> **The ledger edition is retired (2026-12-15).** Sections 6 to 11 below describe a
> square, crop-marked, paper-record design that was never published. The owner rejected
> it. Do not build it, do not add its classes back to `v2.css`, and do not style a new
> screen with it. When this brief and the live site disagree, the live site wins.

Companion brief for the government-scheme catalogue: `docs/design-brief-schemes.md`.

## 1. Job

A Pakistani student needs to find a scholarship they can actually apply for, understand the real requirements, and keep track of the deadline without an account.

The site is not a news feed and not an aggregator. It is a short, verified guide to each opportunity.

## 2. Audience

- Pakistani students, mostly Sindh, aged 16–25.
- Many are first-generation applicants. They may not know what a transcript, an attestation, or a statement of purpose is.
- They arrive on a cheap Android phone, often on mobile data, sometimes on a slow connection.
- They are cautious. They have seen fake scholarship pages and paid "agents".
- They compare a few options quickly, then commit to one.

## 3. One action per page

| Page | Primary action | Secondary actions |
| --- | --- | --- |
| Home | Find scholarships: use search and filters | Open a guide |
| Listing | Apply on the official portal (only when the cycle is open or upcoming and has a real apply URL) | Save to My Applications, visit the official page |
| Archive | Browse open scholarships (go home) | Open a closed guide |
| My Applications | Browse scholarships when empty; export the backup when there are saved items | Change status, add a note, remove |
| Unconfirmed | Open the page where the lead was found | Browse the main listing |
| About | Browse scholarships | Report an issue |
| 404 | Go home | Browse the archive |

Only one saturated primary button per viewport. The Apply button is the only saturated action on a listing. When Apply is not safe, the page explains why instead of showing a dead button.

### Unconfirmed page

- **Job:** show the leads the robot found elsewhere, honestly, so a student can decide whether a pointer is worth opening — without mistaking it for a verified scholarship.
- **Audience:** the same student, mid-comparison, who has already seen the main listing and wants to know what else exists.
- **One action:** open the page where the lead was found. It is an external link, not an Apply button. The page's primary action is to return to the verified listing.
- **Proof:** every lead names where it was found and says, in plain words, that it is an unconfirmed pointer. It never shows a deadline, an amount, or an Apply button, and it is never dressed as a verified scholarship.

## 4. Proof at the moment of doubt

- Every listing links to the official page and shows when it was last checked.
- Each listing carries one page-level source list, behind a compact "Where this comes from (N)" button. That list is the proof: there is no trust score, no per-fact URL, and no quote beside a fact.
- A missing deadline is never shown as a date. It says exactly "Not listed". An unknown funding amount says "Not confirmed".
- Only fields the verifier passed are published. A value that did not pass stays missing rather than guessed.
- Eligibility says "Likely eligible", never "You qualify".
- The demo banner is visible until a real automation run succeeds.
- No login, no tracking, and no server copy of the student's applications.

## 5. Tone

Calm, plain-spoken, and specific. Short sentences. No hype. No "unlock your future". No exclamation marks. Explain a term the first time it appears. The student should feel informed, not sold to.

## 6. The three things this site must never look like

1. A generic purple-on-white SaaS landing page with three identical feature cards.
2. A government portal with dense forms, jargon, and no clear next step.
3. A scholarship spam site with ads, pop-ups, fake urgency, and no sources.

## 7. Art direction

- Civic Scholar, ledger edition: warm parchment surfaces, white record cards with cut corners, a dot-grid paper backdrop, hairline rules, stamp-red marks, and a disciplined forest-emerald status accent. The subject is guidance and trust, not finance or entertainment.
- Every panel reads like a printed official record: mono labels, tabular numerals, crop marks around the hero, and a status spine on each card. Nothing is rounded; controls are square, pills are gone.
- One saturated accent for the primary action. Everything else is neutral or a status tint.
- Type: Lato for headings and body, Newsreader for the display line, Red Hat Mono for labels, metadata and numerals. Hierarchy comes from weight, tracking and scale, not from extra faces.
- Verification is visible, not loud: the page-level source list, a "last checked" date, and a deadline countdown pill. No fact wears a verified, provisional or unverified badge.
- Generous space around text. Cards group by proximity and a hairline border; borders are not the primary grouping device.
- Light and dark modes use the same semantic tokens. Dark mode is a first-class palette, not an inversion.
- No gradients, no glassmorphism, no Material Symbols, no emoji as icons.
- Hero exception (approved 2026-12-06): the home backdrop photograph stays as
  the one approved image. Provider logos may be added as manually reviewed
  marks, each beside a link to the provider's official page. No other
  photography.

## 8. Palette

Use the ledger tokens in `src/styles/v2.css`. Do not add raw hex values to components.

| Role | Token | Light | Dark |
| --- | --- | --- | --- |
| Paper (page) | `--paper` | `#f4f1ea` | `#0a0a0a` |
| Card | `--card` | `#fbfaf7` | `#141414` |
| Ink (text) | `--ink` | `#0e2a22` | `#eeeeee` |
| Muted ink | `--ink-60` | ink at 72% | ink at 68% |
| Hairline | `--ink-18` | ink at 18% | ink at 16% |
| Dot grid | `--dot` | ink at 10% | ink at 7% |
| Stamp (mark, saved) | `--stamp` | `#b53d17` | `#fab283` |
| Open | `--c-open` | `#177245` | `#7fd88f` |
| Upcoming | `--c-soon` / `--c-soon-text` | `#d96b1b` / `#b84d08` | `#f5a742` |
| Closed | `--c-shut` | `#b91c1c` | `#e06c75` |
| Provider logo plate | `--logo-plate` | `#12211c` | `#0f0f0f` |

A provider logo file is white-on-transparent, so it sits on the dark `--logo-plate` in both
themes; a logo with its own colour sits on `--paper`. The plate is a token, never a raw hex.

Status tokens carry meaning with a dot, a label and a colour together, never colour alone.

All documented text pairs are at least 4.5:1; control borders at least 3:1. See `docs/design-direction.md` for the measured table.

## 9. Type and space

- Headings and body: Lato. Display lines: Newsreader. Labels, metadata and numerals: Red Hat Mono. The faces are loaded through `tailwind.config.mjs` (`font-headline`, `font-display`, `font-body`, `font-mono`).
- Type scale (Tailwind): `display-lg` 36/42, `display-lg-mobile` 28/34, `headline-lg` 24/30, `headline-md` 18/24, `title-md` 16/22, `body-md` 15/22, `body-sm` 13/19, `label-lg` 14/20, `label-sm` 12/16, `mono-sm` 12/16.
- Body text is 16px minimum in prose. Measure 45–75ch. Body leading 1.5–1.625.
- Badges, chips, provider names and metadata may use 11–13px; prose and card titles may not.
- Numerals in dates, money and counts use `font-variant-numeric: tabular-nums`.
- Spacing: 4px base (`--space-1` to `--space-12`). Corner radius is 0 everywhere; cut corners on primary controls come from `--cut`. No pills, no rounded cards.
- The `.ledger-card` spine is 3px: `--c-open`, `--c-soon`, `--c-shut` by cycle state.
- Hierarchy comes from contrast of scale, weight, and space, not from making everything bigger.

## 10. Motion

Minimal. Fades and small shifts only. The growing meter is the only loop, and it runs once on entry. No parallax, no bouncing cards, no autoplay. Every transition is disabled under `prefers-reduced-motion: reduce`. Feedback appears under 100ms; anything slower shows progress.

## 11. Token sheet

These are the names to use for the published surface. The values live in `src/styles/v2.css`.

```css
--paper; --card; --ink; --ink-60; --ink-18; --dot;
--stamp; --c-open; --c-soon; --c-soon-text; --c-shut; --cut; --logo-plate;
```

Component classes: `.page-shell` (dot grid), `.crop` (registration marks), `.stamp` (double-ring
mark), `.u` (stamped underline), `.meter` (segmented bar), `.sec`
(numbered section rule), `.rule`, `.lattice`, `.ledger-card` (status spine), `.cut-btn` (cut-corner
primary), `.ledger-chip`, `.nav-link`. The verified seal is the `verified-seal` sprite icon
(a rosette with a check), and the unverified mark is `unverified-seal` (the same rosette with an
exclamation), never a warning triangle.

The older Material tokens (`--v2-*`, `--color-*` in `src/styles/global.css`) remain defined
because legacy utilities such as `light-*` still resolve to them, but no published surface should
use them for new work. The verified, provisional and unverified tokens stay defined for the lead
pages and the eyebrow label; no published fact is labelled with them.

## 12. Definition of done

- [ ] The four brief answers are visible in the layout.
- [ ] One primary action is isolated and unmissable.
- [ ] The palette and type come from the subject; no banned defaults.
- [ ] 360, 768, 1024, and 1440 px are clean; no horizontal overflow.
- [ ] Standalone touch targets are at least 44×44 px. Inline prose links are exempt.
- [ ] All states exist: hover, focus-visible, active, disabled, loading, empty, error, success.
- [ ] Body contrast is at least 4.5:1; meaning never rides on color alone.
- [ ] `prefers-reduced-motion` is honored.
- [ ] The trust rules in `AGENTS.md` hold.
- [ ] The rubric score is at least 90 with zero automatic fails.
