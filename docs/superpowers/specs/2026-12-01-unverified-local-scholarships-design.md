# Design — Unverified local scholarships (Approach A)

Date: 2026-12-01
Status: draft for approval
Owner: primary agent

## Intent

The tracker is built for **Sindhi students in Sindh**. Today it lists only
scholarships whose every fact is confirmed on an official page, and it quarantines
everything else on a hidden `/leads/` page with no deadline, amount, or Apply
button.

The subject wants the site to also surface **small local scholarships** — a
private school in Karachi, a local trust, a community programme — that a Sindh
family might actually use but that have **no official, verifiable web page**.
Under today's rules those never appear, which is exactly the gap.

Approach A: add an **unverified tier** to the existing engine. A scholarship the
robot finds but cannot confirm on an official page publishes as a **full card**,
identical to a verified one in every field and filter, differing **only** by an
**Unverified badge**. Nothing about the verified pipeline changes.

## The eligibility rule (unchanged, restated)

A scholarship lists only if a **Sindh student is eligible**:

- National / all-Pakistan / "any district" schemes → Sindh included → list.
- Punjab-only, Kashmir-only, Balochistan-only, foreign-for-own-citizens → not
  eligible → do not list.
- Local Sindh schools / trusts → audience is Sindh → list (as unverified if no
  official page).

This is an **eligibility** filter, not a geography filter.

## Goals

- Unverified local scholarships appear as full cards in the main feed, archive,
  search, and every filter (including "Likely eligible").
- The only visible difference is an **Unverified badge**; hover/click reveals a
  short plain-language explanation and the risk (not from a verified source; may
  be inaccurate or spam; confirm with the school; never pay an agent).
- Apply / official URLs work on unverified cards, framed as "at your own risk."
- Verified programs keep their exact current behavior and trust guarantees.
- Extends the audience **down to school grades** (Grade 1 upward), not only
  university levels.

## Non-goals (explicitly deferred)

- **No smart eligibility engine yet.** "Likely eligible" stays the basic
  level-match it is today. A profile-based engine (local-storage account with
  education history) is a **separate future project**, not this one.
- No change to how verified facts are sourced or gated.
- No new ranking or trust score.
- No accounts, no server storage.

## Anti-goals (what would make this a failure)

- An unverified card that looks verified (missing or ambiguous badge).
- Unverified spam presented as confirmed fact, or an Apply button with no risk
  framing.
- Verified listings becoming less trustworthy because the unverified tier leaked
  into the verified data or the "verified" label.
- A Sindh-ineligible scholarship (Punjab-only, etc.) appearing because the net
  widened.

## Current state (what this touches)

- `src/data/programs/*.json` — verified programs, validated by `ProgramSchema`
  (`src/lib/schema.ts`). Rendered as full cards.
- `src/data/leads/*.json` — unconfirmed pointers, validated by `LeadSchema`,
  loaded separately (`src/lib/leads.ts`), deliberately kept out of the feed,
  search, archive, and tracker; shown stripped on `/leads/` (`noindex`).
- Orchestrator publish gate (`scripts/pipeline/publish.ts`, `orchestrator.ts`):
  a draft field with no verifier pass is dropped; a program with no official
  source does not publish (fail-closed).
- `STUDY_LEVELS = matric → intermediate → bachelor → master → phd`
  (`src/lib/constants.ts`). No grade or age model.
- Card badge logic: `src/components/ListingCard.astro` already has an
  `unverified` tone (used for leads).

## Approach

Add a **third program state: `unverified`**, carried on the Program record, and
route fail-closed research results into it instead of dropping them.

### Data model

- Add `verification: "verified" | "unverified"` to `ProgramSchema`
  (default `"verified"` so all existing files stay valid; the loader backfills).
- Unverified programs are **full `Program` records** — same cycles, dates,
  funding, eligibility, sources, Apply URLs — written to
  `src/data/programs/` like any other. The flag is the only structural change.
- `STUDY_LEVELS` gains school grades. Add a separate `grade` vocabulary
  (`grade-1 … grade-12`) used by `applicantStages`/`fundedLevels` for
  school-level awards, kept distinct from the degree levels so the future
  eligibility engine can reason about both. (Exact enum shape is a builder call;
  the requirement is "a Grade-3 scholarship can be stored and filtered.")
- `sources` on an unverified program lists the pages actually seen (often a
  single non-official page). The badge, not the source list, carries the trust
  signal.

### Pipeline

- In the orchestrator, when a researched draft **fails the official-source gate**
  (no official host / verifier passes no field) but still has a usable title,
  provider, and at least one real source URL, publish it with
  `verification: "unverified"` instead of pausing/failing. A draft with no real
  source at all still does not publish.
- The per-field verifier gate is **relaxed only for the unverified tier**: fields
  the model reported are kept as reported (clearly under the unverified badge),
  never invented. A missing value still reads "Not listed" / "Not confirmed".
- Verified publishing is untouched: official-source gate and per-field pass
  required exactly as today.
- Discovery net widens to allow non-official sources **only** as unverified
  candidates; the Sindh-eligibility rule still applies before anything is added.

### Presentation

- `ListingCard.astro`: unverified cards render the **Unverified badge** (existing
  `unverified` tone) in place of Active/Closed; everything else identical.
- New small disclosure (hover/focus/click) with the plain-language explanation
  and risk line. Accessible: works on keyboard focus, not hover-only.
- Detail page (`src/pages/listing/[slug].astro`): a visible unverified banner with
  the same explanation; Apply/URL buttons get "at your own risk" framing.
- Unverified cards are **included** in the main feed, archive, search, and the
  "Likely eligible" filter — same as verified.
- `/leads/` page stays as-is for raw, not-yet-researched pointers; an unverified
  program is a step beyond a lead (it has been researched into a full record).

## What's left to the builder

- Exact `grade` enum and how it coexists with `STUDY_LEVELS` in the schema and
  filters (must not break the 61 existing programs or saved tracker entries).
- Precise placement/wording of the badge disclosure and detail banner to satisfy
  WCAG AA and the 44px target rule.
- How discovery distinguishes "official host" from "non-official" for the
  unverified route without mislabeling a real official page as unverified.
- Migration/backfill: default `verification` on load; no hand-editing of the 61
  files.

## Resolved decision

- Unverified cards show deadline/amount **as reported** (e.g. "Expected Oct
  2027", "Rs 2,500/mo as reported") under the Unverified badge — never as a
  confirmed date. The badge is the trust signal: verified vs unverified tells
  the reader what to believe and that an unverified listing is at their own
  risk. A missing value still reads "Not listed" / "Not confirmed".