# Design brief - government schemes

Last updated: 2026-12-14
Owner: design-lead (drafted with Phase 0 evidence; awaiting design review)
Companion to: `docs/design-brief.md`
Status: draft for the lean v1 (`/schemes/` and `/schemes/[slug]/`)

The main brief still governs the site: Civic Scholar, ledger edition, warm
parchment, white record cards with cut corners, dot-grid paper, hairline rules,
stamp-red marks, forest-emerald status accent. This companion answers the four
questions for the two new screens. It adds no colours, fonts or tokens.

## 1. Job

A Pakistani citizen who is not looking for a degree needs to find a government
scheme they may qualify for, understand exactly what it gives, and know how to
apply, without an account and without trusting a random Facebook post.

The page is a short, checked register of schemes. It is not a news feed, not a
benefits calculator, and not a directory of every government service.

## 2. Audience

- The same student as the main brief, plus their family: a parent looking for a
  loan, a widow looking for a card, a farmer looking for a subsidy.
- Mostly Sindh and Punjab, on a cheap Android phone, on mobile data.
- They have seen fake scheme pages and paid agents. They need to see the
  government page, not a promise.
- They compare two or three schemes quickly, then act on one.

## 3. One action per page

| Page | Primary action | Secondary actions |
| --- | --- | --- |
| Schemes index | Narrow to a category, then open a scheme | Open the official page |
| Scheme detail | Apply on the official portal, only when the scheme is open or rolling and the URL is official | Open the official page, go back to all schemes |

Only one saturated button per viewport. On the index there is no saturated
button at all; the cards are links, and the category chips are quiet
`ledger-chip` controls. On a detail page the Apply button is the only saturated
action. When Apply is not safe, the page explains why instead of showing a dead
button.

## 4. Proof at the moment of doubt

- Every detail page lists the official pages it was built from, behind one
  compact "Where this comes from (N)" button.
- Every card and detail page shows "Last checked: <date>".
- A missing deadline reads exactly "Not listed". A missing amount reads
  "Not confirmed".
- A repayable loan says "Repayable loan" wherever the benefit is named.
- An announced scheme says "Announced - the application process is not
  published yet" and has no Apply button.
- A closed scheme stays visible with its guide and no Apply button.
- No trust score, no per-fact badge, no quote beside a fact.

## 5. Tone

Calm, plain, specific. Short sentences. Explain a term the first time it
appears ("BISP Dynamic Registry", "protectorate fee"). No hype, no urgency, no
exclamation marks. The reader should feel informed, not sold to.

## 6. What these pages must never look like

1. A benefits calculator or a "check if you qualify" quiz.
2. A government form with jargon and no next step.
3. A news feed of announcements, budgets and meetings.
4. A grid of identical cards with no hierarchy.
5. A political handout page with party colours or a leader's portrait.

## 7. Art direction

- Reuse the ledger system exactly: `.page-shell`, `.crop`, `.ledger-card`,
  `.ledger-chip`, `.sec`, `.rule`, `.cut-btn`, `.stamp`, `.u`.
- The status spine on a scheme card uses the cycle tokens by status:
  `--c-open` for open and rolling, `--c-soon` for upcoming and announced,
  `--c-shut` for closed and stale. Meaning always carries a dot, a label and a
  colour, never colour alone.
- Category and jurisdiction are mono labels, not coloured pills.
- No provider logos on scheme pages in v1. Text only. Logos would imply an
  endorsement the page cannot prove.
- The page reads like a printed register: a ruled list on the index, a record
  sheet on the detail page. Repetition of identical cards is a smell.

## 8. Type and space

Reuse the existing scale: `display-lg` / `display-lg-mobile` for the page
title, `headline-lg` for section heads, `title-md` for scheme names,
`body-md` for prose, `mono-sm` for dates, amounts and labels.

- Body text 16px minimum in prose. Measure 45-75ch.
- Numerals in amounts and dates use tabular numerals.
- 4px spacing scale only. Square corners; the cut corner comes from `--cut`.
- No new font, no new weight, no new colour.

## 9. Composition

### Index

- Page head: eyebrow "Government schemes", H1, one-sentence definition, a
  "Last checked" line.
- One row of category chips, horizontally scrollable on phones with a visible
  edge fade. Chips never wrap into a second row; the existing `+N` pattern is
  the fallback if the row overflows.
- Below it, a ruled register grouped by status: Open and rolling first, then
  Upcoming, then Announced, then Closed. Each row is a link with: title,
  provider, one-line benefit, jurisdiction, status, last checked. Not a grid of
  cards.
- Empty state: "No schemes in this category yet", with a link back to all.

### Detail

A record sheet, top to bottom:

1. Eyebrow: category, jurisdiction.
2. H1, provider, status.
3. **What you get** - the benefit in one sentence, then the amount or the
   "Not confirmed" line. A repayable loan is named as a loan.
4. **Who can apply** - a key-value list, not prose. Province, age, registry,
   income, documents.
5. **How to apply** - numbered steps, then the Apply button if safe, then the
   official link.
6. **Deadline** - a date, "Rolling", or "Not listed".
7. **Where this comes from (N)** - the source list and last-checked date.

On phones the Apply button sits in thumb reach, full width, 44px minimum. On
desktop it stays in the right column of the record sheet, not floating.

## 10. States

Every interactive element needs hover, focus-visible, active, disabled,
loading, empty, error and success.

- Category chip: default, hover, focus-visible, selected, disabled.
- Apply: enabled, hover, focus, active, disabled with a reason, external-link
  icon, and a loading state if it ever becomes asynchronous.
- Source disclosure: closed, open, empty.
- Page: no schemes in category, no schemes at all, official page unreachable
  (`stale`).
- Announcement: announced, closed, rolling, open, stale.

## 11. Motion

Minimal, as the main brief. Fades and small shifts only. The status dot does
not pulse. Every transition is disabled under `prefers-reduced-motion:
reduce`.

## 12. Definition of done

- [ ] JOB, AUDIENCE, ONE ACTION and PROOF are visible in the layout.
- [ ] One primary action, isolated and unmissable.
- [ ] No new palette, font or token; zero banned defaults.
- [ ] 360, 768, 1024 and 1440 clean; no horizontal overflow.
- [ ] Standalone targets at least 44x44; inline prose links exempt.
- [ ] All states implemented; AA contrast verified.
- [ ] Apply hidden or explained when not safe.
- [ ] Missing deadline says "Not listed"; missing amount says "Not confirmed".
- [ ] Loans say "Repayable loan".
- [ ] Sources and last-checked visible on every detail page.
- [ ] Rubric at least 90 with zero automatic fails.
