# Design brief — Scholarship Tracker

Last updated: 2026-11-29
Owner: design-lead
Status: approved for the public site
Design direction: Civic Scholar (the local design source in `new ui/` is not committed)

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

- Civic Scholar: warm parchment surfaces, white raised cards, a disciplined forest-emerald accent, and deep slate text. The subject is guidance and trust, not finance or entertainment.
- One saturated accent for the primary action. Everything else is neutral or a tint of the accent.
- One typeface: Inter Variable, for headings and body. Hierarchy comes from weight, tracking and scale, not from a second face.
- Verification is visible, not loud: the page-level source list, a "last checked" date, and a deadline countdown pill. No fact wears a verified, provisional or unverified badge.
- Generous space around text. Cards group by proximity and a hairline border; borders are not the primary grouping device.
- Light and dark modes use the same semantic tokens. Dark mode is a first-class palette, not an inversion.
- No gradients, no glassmorphism, no Material Symbols, no emoji as icons.
- Hero exception (approved 2026-12-06): the home backdrop photograph stays as
  the one approved image. Provider logos may be added as manually reviewed
  marks, each beside a link to the provider's official page. No other
  photography.

## 8. Palette

Use the tokens in `src/styles/global.css`. Do not add raw hex values to components.

| Role | Light | Dark |
| --- | --- | --- |
| Background | `#fbfaf7` | `#0f131c` |
| Surface | `#ffffff` | `#111827` |
| Muted surface | `#f3f4f1` | `#162032` |
| Text | `#0f172a` | `#f1f5f9` |
| Muted text | `#475569` | `#94a3b8` |
| Accent | `#064e3b` | `#4edea3` |
| Accent hover / active | `#047857` | `#10b981` |
| Accent tint surface | `#ecfdf5` | `#064e3b` |
| Accent contrast | `#ffffff` | `#042f1f` |
| Border (decorative) | `#e5e7eb` | `#1e293b` |
| Control border | `#7c8c9e` | `#64748b` |

Status tokens, each with a surface, text and border value:

| Status | Light surface / text / border | Dark surface / text / border |
| --- | --- | --- |
| Urgent | `#fef2f2` / `#991b1b` | `#4c0519` / `#fda4af` |
| Funding | `#e0f2fe` / `#0369a1` | `#0c4a6e` / `#7dd3fc` |

The verified, provisional and unverified tokens stay defined in `src/styles/global.css`
because the lead pages and the eyebrow label still use that green, but no published fact is
labelled with them any more. The source list is the proof, not a badge.

All documented text pairs are at least 4.5:1; control borders at least 3:1. See `docs/design-direction.md` for the measured table.

## 9. Type and space

- Headings and body: Inter Variable. Headings 700 with negative tracking (`-0.02em` at display sizes); body 400; labels 600–700 with slight positive tracking.
- Body text is 16px minimum. Measure 45–75ch. Body leading 1.5–1.625.
- Badges, chips, provider names and metadata may use 11–13px; prose and card titles may not.
- Type scale: `--type-xs` 11px, `--type-sm` 13px, `--type-base` 16px, `--type-lg` 17px, `--type-xl` 20px, `--type-2xl` 24px, `--type-3xl` 30px, `--type-4xl` 36px, `--type-5xl` 44px. Fluid `clamp()` only for the hero heading.
- Numerals in dates, money and counts use `font-variant-numeric: tabular-nums`.
- Spacing: 4px base (`--space-1` to `--space-12`). Radius: 8px controls, 12px cards, 16px panels, 999px pills.
- Hierarchy comes from contrast of scale, weight, and space, not from making everything bigger.

## 10. Motion

Minimal. Fades and small shifts only. No parallax, no bouncing cards, no autoplay. Every transition is disabled under `prefers-reduced-motion: reduce`. Feedback appears under 100ms; anything slower shows progress.

## 11. Token sheet

These are the names to use. The values live in `src/styles/global.css`.

```css
--color-bg; --color-surface; --color-surface-alt;
--color-text; --color-text-muted;
--color-accent; --color-accent-strong; --color-accent-soft; --color-accent-contrast;
--color-border; --color-control-border; --color-focus-ring;
--color-verified-surface; --color-verified-text; --color-verified-border;
--color-provisional-surface; --color-provisional-text; --color-provisional-border;
--color-unverified-surface; --color-unverified-text; --color-unverified-border;
--color-urgent-surface; --color-urgent-text;
--color-funding-surface; --color-funding-text;
--shadow-card; --shadow-raised;
--font-body; --font-heading;
--type-xs; --type-sm; --type-base; --type-lg; --type-xl; --type-2xl; --type-3xl; --type-4xl; --type-5xl;
--space-1; --space-2; --space-3; --space-4; --space-5; --space-6;
--radius-small; --radius-medium; --radius-large; --radius-pill;
```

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
