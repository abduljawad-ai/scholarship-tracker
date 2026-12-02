# Design — Scholarship detail page, matched to the home UI

Date: 2026-12-02
Owner: primary agent
Status: **draft — awaiting approval**

Supersedes: the listing-page layout parts of
`2026-11-30-flexible-detail-and-home-feed-design.md`. The data model, trust
contract, and flexible `details` body stay in force.

## 1. Intent

The home page is now the approved visual language: warm paper, mint-tinted
surfaces, deep green, DM Sans, compact rounded cards, local country flags, and
a dense but calm reading rhythm. The scholarship page must feel like the next
screen from that feed, not a different site.

At the same time, the page is first a **reading page**. A student arrives to
understand one scholarship in depth, not just to tap Apply. The page must make
the permanent facts easy to scan and make variable, AI-discovered facts easy to
read without a new layout for every scholarship.

The previous request said "homepage only"; that scope is replaced. This design
covers `/listing/[slug]/` only. The archive and leads pages keep their current
layouts.

## 2. What the data actually contains

Audited all 80 published programs on 2026-12-02. The 21 leads are pointers and
have no detail pages, so they are out of scope.

### Always present (100% of programs)

| Field | Current shape | Use on the page |
| --- | --- | --- |
| `title` | 14–104 characters | H1; must wrap at 360px |
| `provider` | free text | provider line under H1 |
| `providerType` | gov / university / foundation / org | eyebrow label |
| `country` | 31 values, including regions and "International" | flag chip / place line |
| `officialUrl` | valid HTTPS URL | official-page action and source proof |
| `cycles` | 1–3 per program (66 have one, 13 have two, 1 has three) | cycle selector; dates, status, apply URL |
| `sources` | 1–5 per program | one page-level "Where this comes from" disclosure |
| `lastUpdated` / `firstSeen` | ISO timestamps | "Last updated" and "Last checked" |
| `verification` | verified / unverified | status badge and warning only when unverified |

### Common, but not guaranteed

| Field | Coverage | Current shape | Use on the page |
| --- | --- | --- | --- |
| `funding.type` | 80/80; 13 are `unknown` | fully-funded / stipend / tuition / partial / unknown | funding answer + funding section |
| `fundedLevels` | 69/80 | 0–5 levels | level chips; "Award level" |
| `applicantStages` | 59/80 | 0–5 levels | "Applying from" in eligibility |
| `fields` | 62/80 | 1–74 strings; generic values such as "all", "various", "All disciplines" | fields-of-study line; long lists need a readable wrap |
| `eligibility.nationalities` | 72/80 | currently always `PK` | "Open to" |
| `eligibility.other` | 70/80 | 1–5 rules | "Other requirements" |
| `funding.otherBenefits` | 54/80 | 1–6 items | "What is covered" |
| `eligibility.ageMax` | present on some | number | requirement fact |
| `eligibility.minDegree` | present on some | study level | requirement fact |
| `eligibility.minMarks` | 8/80 | string | requirement fact |
| `eligibility.englishTest` | 9/80 | string | requirement fact |
| `eligibility.experienceYears` | present on some | number | requirement fact |
| `funding.monthlyStipend` | 8/80 | number + currency | funding fact |

### Rare and optional

| Field | Coverage | Use on the page |
| --- | --- | --- |
| `guide.steps` | 12/80 | "How to apply" ordered list |
| `guide.documents` | 4/80 | documents checklist |
| `guide.tips` | 9/80 | "Good to know" under the steps |
| `guide.timeline` | 3/80 | "What happens next" list; not the same as key dates |
| `details` | 0/80 today | flexible body for any new AI-discovered facts |
| `grades` | 0/80 today | omit until real data exists |

### What this means for the layout

- Six programs have no guide, no other rules, and no benefits. Empty sections
  cannot leave empty shells or a page that looks broken.
- Sixty-six programs have one cycle. Multi-cycle tabs cannot dominate the page.
- The largest `fields` list has 74 entries. It cannot become 74 chips in the
  hero.
- Thirteen programs have unknown funding. "Not confirmed" is a real answer, not
  a missing section.
- There are no flexible `details` blocks today. The renderer must be designed
  and tested against fixtures so it works the day the pipeline returns them.

## 3. Chosen approach

**Guided read.** One green summary card, one calm reading sheet, and a narrow
"Before you apply" rail on desktop. A jump list makes the long page navigable.
On phones the rail moves after the reading body; the summary and actions stay
near the top.

This keeps the home-page scanability while giving the page the depth the
student came for.

Rejected:

- **Clean article** (one centered column): readable, but loses the deadline and
  funding overview that makes the home page useful.
- **Briefing board** (many independent fact cards): scannable, but fragments
  long AI prose and makes a variable document look like a dashboard.

## 4. Page structure

### 4.1 Shell

- Add `landing-page listing-page` to the body and use
  `headerVariant="landing"`, so the logo, menu, theme choices, footer, and page
  width match the home page.
- Import the home token layer (`landing.css`) plus a new detail stylesheet.
  Detail rules live under `.listing-page`; do not rewrite the home rules.
- Keep the freshness banner and skip link.
- Remove the old beige "civic" surface treatment from this page by using the
  home tokens.

### 4.2 Top summary card

Order inside one rounded card:

1. Status row: cycle status pill, optional "Unverified" pill, country flag and
   country name, last updated.
2. Provider eyebrow: `Government provider · UK`.
3. H1 and provider line.
4. Compact chips: funding, funded level(s), country. Keep these to one or two
   rows at 360px.
5. Three answer cells: **Deadline**, **Funding**, **Apply**. This is the
   permanent answer-first strip. Missing values say "Not listed" or "Not
   confirmed"; they are never blank.
6. Bottom meta row: last updated, official page link. The source disclosure sits
   directly below the card.

The source panel stays immediately under the summary, as the trust proof. It
uses the existing native `<details>` behaviour.

For multi-cycle programs, the cycle tabs sit between the summary and the
reading sheet. The summary names the selected cycle. With JavaScript, changing
the tab updates the three answer cells; without JavaScript, all cycle panels
are rendered and readable in order.

### 4.3 Reading sheet

The body is one white rounded surface, split by hairline rules. Each section
has a small mint icon tile, an H2, and optional help text. Sections are emitted
only when they have content.

Fixed section order:

1. **Key dates** — Opens, Deadline, Results, Study start. This is a four-cell
   strip on wide screens and a two-column grid on phones. Missing dates read
   "Not listed"; a closed cycle can read "Applications closed".
2. **Funding** — funding type, tuition, stipend, and "What is covered". Only
   known facts become rows. Unknown funding shows one honest "Funding not
   confirmed" note, not three empty rows.
3. **Eligibility** — "Open to", "Applying from", "Award level", and "Fields of
   study" at the top; then only the requirement facts that exist (maximum age,
   minimum degree, minimum marks, English test, experience); then "Other
   requirements". The existing provider-decides note stays.
4. **Documents** — only when the provider lists documents. The current
   checklist is kept; it is local and never uploaded.
5. **How to apply** — ordered steps, "Good to know" tips, and "What happens
   next" timeline when present. If the provider lists no steps but has a safe
   application URL, show one short line and the official page link; do not
   invent steps.
6. **More from the official page** — the flexible body, described in §5.
7. **Sources** — the page-level disclosure stays under the summary, not
   repeated at the bottom.

The old page prints a row for every null eligibility field. That is removed.
Missing facts are omitted, with one short note when the whole eligibility
section has no detail.

### 4.4 Desktop rail

A narrow right rail holds:

- **On this page** — links generated from the sections that actually rendered.
- **Before you apply** — compact cycle status and deadline, official page link,
  save controls, last checked date, and source count.

The rail is sticky on wide screens. The reading sheet stays the visual focus.
On phones the rail moves after the reading body; the jump links appear as a
compact "Jump to a section" disclosure near the top instead.

Do not put a second primary Apply button in the rail. The bottom sticky Apply
bar remains the one saturated action, and appears only when the cycle is open
or upcoming and has a real apply URL.

### 4.5 Mobile order

1. Summary card.
2. Source disclosure.
3. Cycle tabs, if any.
4. "Jump to a section" disclosure.
5. Reading sheet.
6. Before-you-apply card.
7. Sticky Apply bar, only when safe.

The sticky Apply bar gets the home green gradient. Everything else remains
quiet. Save is a quiet button, never the saturated action.

## 5. Permanent fields vs. random AI fields

### 5.1 Permanent fields get a designed home

The fields in §2 that always exist get a fixed position, a fixed label, and a
consistent row/cell treatment. This is what makes the page feel like the same
product on every scholarship.

### 5.2 Variable presence is handled by omission, not empty boxes

The layout is built from a rendered-section list, not from a hardcoded stack of
cards. A section is added to the page and to the jump list only when it has
content. The same list feeds the reading sheet, the rail, and the jump links,
so an anchor can never point at a missing section.

Rules:

- `null` means "not listed", not "unknown to the page". Show the honest label
  only for the three answer fields.
- Do not print rows whose value is missing, except where absence is the answer.
- Do not show a section heading with no body.
- Do not show a "0 documents" or "No steps" shell when there is no section.
- Do not let a long title, long field name, or long URL create horizontal
  overflow. `overflow-wrap: anywhere` is allowed inside prose and tables.
- Never invent a value to make a section look complete.

### 5.3 New AI fields use the flexible body

`details` is the one open extension point. The AI may add facts that do not fit
the permanent schema — seat counts, city lists, additional funding rules,
timings, special eligibility — without a new database column.

The renderer maps a block to a readable element by shape:

| Block | Render |
| --- | --- |
| `heading` | H3 subheading inside "More from the official page" |
| `paragraph` | prose paragraph, 45–72ch |
| `bullets` | list; ordered list when `ordered` is true |
| `key-values` | definition list with the AI's labels; stacks on phones |
| `table` | responsive table in a keyboard-focusable scroll region |
| unknown / future block | safe fallback: string → paragraph, string list → bullets, object → key-values; empty → omit |

The flexible body does not require a per-field design. Any new **label/value
fact** becomes a `key-values` row and renders automatically. The page never
uses `dangerouslySetInnerHTML`; all AI text is escaped by Astro.

This design does not loosen the top-level program schema. Arbitrary top-level
keys still fail validation for trust reasons. New facts belong in the flexible
body, and the page-level source list remains the proof.

## 6. Visual language

Map the page to the home tokens:

| Home token | Detail use |
| --- | --- |
| `--lp-page-bg` | page wash, with the same soft green top light |
| `--lp-card` / `--lp-card-border` | summary, reading sheet, rail |
| `--lp-card-shadow` | surfaces; no heavy borders |
| `--lp-ink` / `--lp-muted` | headings / secondary copy |
| `--lp-green` / `--lp-mint` | links, icons, active pills, answer accents |
| `--lp-tag-bg` / `--lp-tag-text` | chips and level labels |
| `--lp-btn-bg` | Apply's only saturated button |
| `--lp-blue-bg` / `--lp-blue-text` | optional secondary facts, used sparingly |

- DM Sans is the family on this page via the home shell.
- H1: `clamp(28px, 4vw, 42px)`, weight 750–800, tight tracking, no fixed
  height. Long titles wrap naturally.
- Section titles: 20–22px, weight 700. Body: 16px minimum.
- Chips and pills: 13–14px with 9–11px vertical padding. Answer values: 17–20px
  with tabular numerals.
- Icons use the existing inline `Icon` component. No emoji, no icon font.
- One primary green button per viewport. Status is always carried by text as
  well as colour.
- Dark mode follows the home dark tokens; no detail-only purple, black, or
  off-palette surfaces.

## 7. States

| State | Behaviour |
| --- | --- |
| Open with safe apply URL | Green Apply bar; rail offers save and official page |
| Open without apply URL | No Apply button; plain reason under "Before you apply" |
| Upcoming | Status pill and deadline; Apply only when the existing `canApply` rule allows it |
| Closed / archived | No Apply; closed pill; dates remain readable |
| Missing deadline | "Not listed"; no countdown, no guessed date |
| Unknown funding | "Not confirmed"; funding section still explains what is known |
| Unverified | Unverified pill and warning banner; no false certainty |
| Sparse program | Summary + sources + one or two sections; no empty shells |
| Multiple cycles | Tabs stay compact; every cycle remains readable without JS |
| Saved application | Quiet "Saved" state from the existing tracker; lives in the rail |
| Long AI content | Wraps, scrolls tables, and grows without breaking the grid |

## 8. Responsive contract

- 360×800, 768×1024, 1024×768, 1440×900.
- Summary card uses one column at 360; answer cells stack with dividers.
- At 768 the reading sheet is full width; the rail moves below it.
- At 1024+ the rail returns as a 280–320px sticky column; the reading measure
  stays 45–75ch.
- Tables scroll inside their own region; the document never gains horizontal
  overflow.
- All standalone targets at least 44×44px; inline prose links are exempt.
- Sticky elements do not cover the footer or the Apply bar.

## 9. Accessibility and no-JS

- Keep the skip link, semantic `article`, one H1, ordered H2/H3 structure, and
  the existing cycle tab pattern (roving `tabindex`, arrow-key support).
- Section jump links are real anchor links with visible focus rings.
- The source disclosure stays a native `<details>`.
- The document checklist stays native checkboxes with labels.
- Every AI paragraph and table cell is escaped text, never raw HTML.
- The page is fully readable without JavaScript. The tracker, cycle tabs, and
  summary sync are enhancements; the server renders every cycle and every
  section.
- Axe: zero serious/critical issues in light and dark modes.

## 10. Implementation shape

- `src/pages/listing/[slug].astro` — rewrite the page shell, summary, reading
  sheet, rail, and conditional section list. Keep existing data selectors,
  trust logic, cycle logic, tracker, share, and source props.
- `src/components/DetailBlocks.astro` — keep the flexible block renderer, but
  give it the new reading treatment and the fallback/shape handling in §5.3.
- `src/components/SectionCard.astro` — support the new icon/heading treatment
  without changing its data contract.
- `src/components/StatusPanel.astro` — keep the save/official/deadline content,
  restyle it as the rail card.
- `src/components/ApplyBar.astro` — keep the one-primary-action rule and home
  green gradient.
- `src/components/SourcesPanel.astro` — keep native disclosure; token-only
  restyle for the new shell.
- `src/styles/listing.css` (new) — detail-only rules scoped under
  `.listing-page`; use `--lp-*` tokens. `landing.css` stays the home stylesheet.
- `src/scripts/listing.ts` — add cycle-summary sync if the summary is to update
  from tabs; keep the no-JS server-rendered fallback.
- `src/pages/listing/[slug].astro` metadata and canonical URL stay unchanged.

No permanent data fields are added. `details` remains the escape hatch for new
AI facts. If the pipeline later emits a new field that is not in the permanent
schema, it must be returned inside `details` as a supported block; the page then
renders it without a new section design.

## 11. Acceptance

- The detail page uses the home header, footer, DM Sans, green/mint tokens,
  rounded card language, and local flag assets.
- All 80 programs render correctly, including the six sparsest programs.
- The four viewports have no horizontal overflow.
- Permanent sections appear in the same order on every program.
- Missing optional sections leave no empty headings or empty cards.
- Long titles (104 characters) and long field lists wrap cleanly.
- `details` fixture renders heading, paragraph, bullets, ordered bullets,
  key-values, and table blocks; unknown shapes fall back readably.
- One primary action per viewport; Apply appears only when the existing trust
  rules allow it.
- Typecheck, unit tests, build, and the full E2E suite pass.
- Design screenshots are captured at 360/768/1440, including a sparse program
  and a rich program; review score at least 90 with zero automatic fails.
- No changes to the archive, leads, home feed, data trust rules, or tracker
  storage format.

## 12. Out of scope

- Rewriting the home page again.
- Redesigning archive, leads, about, 404, or My Applications.
- Changing the data pipeline or trust model.
- Adding new top-level JSON fields to `ProgramSchema`.
- Adding a new font, icon family, or colour system.
- Changing how the tracker stores saved applications.
