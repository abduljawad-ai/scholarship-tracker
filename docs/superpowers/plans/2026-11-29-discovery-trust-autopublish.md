# Discovery, trust, and auto-publish — implementation plan

Date: 2026-11-29
Spec: `docs/superpowers/specs/2026-11-29-discovery-trust-autopublish-design.md`

## P1 — search and discovery

- [x] Shared key-pool parser (`scripts/pipeline/key-pool.ts`).
- [x] Brave, Exa, Tavily providers with one normalized result shape.
- [x] Search client: budgets, per-key cooldown, cache, fallback.
- [x] Search state in `pipeline/state.json`.
- [x] Search discovery: queries from the registry, official-host filter, frequency guard.
- [x] Search results routed to candidates or leads; aggregators followed, never quoted.
- [x] Workflow exports `BRAVE_API_KEY`, `EXA_API_KEYS`, `TAVILY_API_KEY`.
- [x] Registry expanded with official providers.

## P2 — trust and leads

- [x] `scripts/pipeline/trust.ts`: factors, bands, gates, tests.
- [x] `TrustSchema` and `LeadSchema` in `src/lib/schema.ts`.
- [x] `src/data/leads/` store, loader, and atomic writes.
- [x] `/leads/` page: noindex, no dates, no Apply, trust breakdown.
- [x] Nav link "Unconfirmed"; sitemap excludes `/leads/`.
- [x] Brief update before the leads UI.

## P3 — auto-publish

- [x] Route candidates: program, lead, or rejected.
- [x] New official program: extract, verify, write a provisional program file.
- [x] Program trust stamp written with the score and factors.
- [x] Existing programs keep their merge path; no cycle is overwritten.
- [x] `pipeline/candidates.json` becomes an audit trail.

## P4 — UI and operations

- [x] Trust stamp and explanation on listing cards and the detail page.
- [x] Unknown levels/funding render as "Not confirmed", never invented.
- [x] Runbook and About copy describe auto-publish and leads.
- [x] Full gate: typecheck, unit, build, e2e, design shots.
- [ ] Design rubric score at 90 with zero automatic fails (`docs/design-review.md`).

## P5 — production hardening

Found by auditing the shipped pipeline against its own promises.

- [x] A failed search pass records `lastSearchAttemptAt` only, so one bad run no
      longer silences search for 20 hours; a 2-hour backoff prevents a broken
      provider from burning the monthly budget.
- [x] A lead whose URL is later published as a program is marked `promoted`
      with `promotedTo`, written to disk, and removed from the Unconfirmed
      shelf. The page copy now keeps its promise.
- [x] `pruneCandidates` ages out published/lead/rejected audit entries after
      90 days; pending entries are still never dropped.
- [x] Routing runs independently of `--no-discovery`, so a maintenance run
      drains the pending queue instead of stranding it.
- [x] `routingResult.errors` reaches the run report instead of being swallowed;
      a stuck candidate now says why.
- [x] The report and summary count search candidates, leads, and promotions.
- [x] Tests: provisional-program route, lead promotion, `visibleLeads`,
      candidate pruning, failed-pass state, retry backoff, routing with
      discovery off, `/leads/` noindex + no date/Apply, sitemap exclusion.

