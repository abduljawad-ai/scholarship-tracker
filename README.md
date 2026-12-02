# Scholarship Tracker
<img width="1920" height="1080" alt="image" src="https://github.com/user-attachments/assets/f1783c7e-882d-41b7-8ab1-25849c0d533c" />

Free, independent scholarship guidance for Pakistani students, focused on Sindh.
Every listing is a step-by-step guide built from official pages and documents, with
its source list and the date it was last checked. There are no accounts, and the
application tracker stays in your browser.

**Current status: public site with a live data pipeline.** The daily pipeline
(`.github/workflows/pipeline.yml`, `scripts/pipeline/`) researches each scholarship
with a reasoning agent, verifies the result per scholarship, and commits each finished
one. `src/data/run-status.json` drives the freshness banner: `sample` always shows the
demo notice, `live` shows a warning when the last successful run is missing or older
than 36 hours. The `--live` flag is only set by a clean run, so the banner never claims
live data without one. The listings are still a small, growing set.

## Stack

- [Astro](https://astro.build) 7, static output
- Tailwind CSS v4 plus a token-based custom design system
- TypeScript strict, Zod schemas for listing data
- Vitest for unit tests, Playwright + axe-core for browser and accessibility tests
- Cloudflare Pages (free plan) for hosting

## Requirements

- Node.js 24 (the version used by CI and Cloudflare Pages)

## Quick start

```bash
npm ci
npm run dev        # http://localhost:4321
```

## Scripts

| Script | Purpose |
| --- | --- |
| `npm run dev` | Start the development server |
| `npm run build` | Build the static site to `dist/` |
| `npm run preview` | Preview the production build |
| `npm run typecheck` | Type-check Astro and TypeScript files |
| `npm test` | Run unit tests (Vitest) |
| `npm run test:e2e` | Build fresh and run Playwright tests on port 4322 |

## Pages

- **Home** — search, study-level/country/funding filters, deadline window,
  “likely eligible” toggle, sorting, pagination, and server-rendered cards that work
  without JavaScript
- **Listing** — eligibility, documents, timeline, funding, how and where to apply,
  one page-level source list behind a “Where this comes from” disclosure, save to My
  Applications, share, and report a problem
- **Archive** — closed cycles kept for reference, clearly labelled, with no Apply
  buttons
- **My Applications** — on-device statuses, notes, deadline countdowns, and
  export/import backup
- **About** — how sourcing, verification, privacy, and independence work
- **404** — a useful page with links back to current and archived scholarships

## Data and trust model

Listings live in `src/data/programs/*.json` and are validated against
`src/lib/schema.ts` on every build. Each program has stable `programId` values and
one or more cycles, so a saved application survives when a new cycle opens.

- **Official provenance is the gate.** A program publishes only when every page it was
  researched from is on an official host, or is clearly linked from one. News sites
  and aggregators are discovery only.
- **One source list, no per-fact quote.** Each program lists the pages it came from,
  with the date each was last checked. There is no trust score.
- **Verification is per scholarship.** A second model checks the draft against the
  pages the research session read and passes or drops each field. A field that does
  not pass stays missing.
- **Missing values stay missing.** A missing deadline says “Not listed” and is never
  rendered as a date; an unknown funding type says “Not confirmed”. Apply appears only
  for an open or upcoming cycle with a real apply URL.

“Likely eligible” is a conservative guide based on study levels, never a provider’s
decision.

`src/data/run-status.json` drives the freshness banner: `sample` always shows the
demo notice; `live` shows a warning when the last successful run is missing or older
than 36 hours.

## Testing

```bash
npm run typecheck
npm test
npm run build
npm run test:e2e
```

The e2e suite covers the home filters, the listing deadline and Apply rules, the source
disclosure, archive, tracker persistence, metadata/sitemap, the demo banner, axe
accessibility checks, and 375 px overflow. Unit tests cover schema validation, selectors,
eligibility,
filters, formatting, the tracker, freshness, and the 2,000-listing index budget.

## Design workflow

The repo uses a small design system adapted from the opencode Design OS:

- [AGENTS.md](AGENTS.md) — project rules, including the trust and accessibility rules.
- [docs/design-brief.md](docs/design-brief.md) — the job, audience, one action per page, and proof.
- [docs/design-review.md](docs/design-review.md) — the 18-check rubric and automatic fails.
- `npm run design:shots` — full-page screenshots at 360, 768, and 1440 px in `test-results/design-review/`.

In opencode, `/brief` writes the brief, `/review` scores the site, and `/polish`
does the final pass. The reviewer is read-only; it files fixes for the build agent.

## Deploy

The site is designed for Cloudflare Pages on the free plan:

- Build command: `npm run build`
- Output directory: `dist`
- Node: 24
- Production branch: `main`

Every push to `main` becomes a production deployment; other branches and pull
requests get preview URLs. Rollback is a previous-deployment promotion in the
Cloudflare dashboard.

See **[docs/runbook.md](docs/runbook.md)** for the full checklist, rollback steps,
placeholder values to replace, and troubleshooting. In particular, replace the
placeholder origin in `astro.config.mjs` and `public/robots.txt` before launch. The
report-issue links already point at the project repository; make that repository
public before launch if you want visitors to be able to file issues.

## Documentation

- [Design blueprint](docs/superpowers/specs/2026-11-26-scholarship-tracker-design.md)
- [Plan 1 — public site foundation](docs/superpowers/plans/2026-11-27-foundation-public-site.md)
- [Design direction](docs/design-direction.md)
- [Design brief](docs/design-brief.md)
- [Design review rubric](docs/design-review.md)
- [Deployment runbook](docs/runbook.md)
