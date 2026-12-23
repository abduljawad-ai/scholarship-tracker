# Architecture

Scholarship Tracker is a static Astro site plus a scheduled data pipeline. There
is no server, database, or account system at runtime.

## The site

- **Astro 7, static output.** Pages are rendered at build time from JSON files in
  `src/data/`. The build output is plain HTML, CSS, and a small amount of
  JavaScript for filters, search, and the on-device tracker.
- **Data is validated on every build.** `src/lib/schema.ts` (Zod) rejects a
  malformed listing. A build that fails validation does not deploy.
- **The tracker is local.** Saved applications and notes live in `localStorage`.
  Export/import is the only way data leaves the device, and the user starts it.
- **Hosting is Cloudflare Pages**, permanently at
  `https://scholarships-pk.pages.dev`. The `scholarships-pk` project is connected
  to this repository and builds `main` on every push (`npm run build` → `dist`,
  Node 24). There is no deploy token, so a missing credential cannot freeze the
  site — the failure that stale-dated it for six days in December 2026.
  `wrangler.site.toml` can still mirror the same `dist/` to a Worker by hand, but no
  mirror is deployed: the old `workers.dev` copy and the second Pages project were
  deleted on 2026-12-15 because both served stale builds. Any copy that exists carries
  the same canonical tag, so search engines see one address. The origin is pinned
  in `astro.config.mjs`, `public/robots.txt`, and `tests/unit/canonical.test.ts`,
  and the test fails if they disagree. `pages.dev` is a Cloudflare subdomain, so
  the project and account must be kept; is-a.dev rejected the registration (the
  site is not software-development related), and `scholarships.workers.dev` cannot
  exist because Cloudflare owns that zone and a worker URL needs a worker name.
- **Freshness is visible.** `src/data/run-status.json` carries `mode` and
  `lastSuccessfulRun`. The banner is rendered at build time and re-evaluated in
  the browser, and it can be dismissed for the session.

## The data

| Path | Purpose |
| --- | --- |
| `src/data/programs/*.json` | Published scholarships. One file per program, one or more cycles. |
| `src/data/schemes/*.json` | Published government schemes. One file per scheme, no cycles. Written by `npm run scheme:seed` today; the Phase 2 pipeline reuses the same writer. |
| `src/data/leads/*.json` | Unverified pointers. `noindex`, not in search, archive, or the sitemap. |
| `src/data/run-status.json` | Last successful pipeline run, used by the freshness banner. |
| `pipeline/research/*.json` | What each research session read and concluded. Committed as provenance. |
| `pipeline/state.json` | Resume state: sessions, page hashes, failures. Committed so a run can continue. |
| `pipeline/runs/*.json` | Per-run reports. Uploaded as GitHub Actions artifacts. |

A program publishes only when its sources are official. A verifier reads the
draft against the pages the research session fetched and passes or drops each
field. Missing values stay missing: “Not listed” for a deadline, “Not confirmed”
for funding. Apply appears only for an open or upcoming cycle with a real apply
URL.

## The pipeline

`.github/workflows/pipeline.yml` runs `scripts/pipeline/main.ts` on a schedule
(and by manual dispatch). The orchestrator:

1. Picks seeds from the known list and the backlog.
2. Runs research sessions in parallel against a shared key pool, respecting each
   provider's RPM/RPD/TPM/TPD.
3. Extracts a structured draft from official pages.
4. Verifies the draft with a second model.
5. Writes the program JSON, the research record, and the resume state.
6. Commits each finished scholarship using its normal message. Data commits
   must not carry `[CF-Pages-Skip]`, `[CI Skip]`, or `[Skip CI]`: Pages reads
   commit messages and would skip the build, freezing the site. Each batch
   push is published by Pages when it lands.

A run that publishes at least one program writes `run-status.json` with a fresh
timestamp and commits it, so the freshness banner moves forward. Every data
commit is a push to `main`, so the site publishes as soon as the commit lands,
usually around 03:20 PKT.

## Deploy

- **Site:** Cloudflare Pages Git integration. A push to `main` builds and
  publishes `dist/`. No GitHub secret is involved.
- **Quality gate:** `.github/workflows/ci.yml` runs typecheck, unit tests, the
  eval replay, the production build, and Playwright on the same push. The Pages
  build itself validates every program against `src/lib/schema.ts`, so malformed
  data fails the deploy instead of publishing.
- **Health check:** `.github/workflows/pages.yml` runs daily (dispatched by
  `worker/`) and fails if the canonical origin stops returning the published
  contract — 200 on real pages, 404 on unknown paths, the right canonical origin
  in `sitemap-index.xml`, `robots.txt`, and a listing page.
- **Fallback host:** `wrangler.site.toml` deploys the same `dist/` to Workers by
  hand if the Pages project is ever blocked or removed.
- **Cron:** `worker/` dispatches the pipeline at 03:17 PKT and the health check at
  07:00 PKT.
- **Runbook:** [docs/runbook.md](runbook.md) covers setup, rollback, and
  troubleshooting.

## Tests

- **Unit (Vitest):** schema validation, selectors, eligibility, filters,
  formatting, tracker, freshness, pipeline modules, government-scheme schema,
  status, apply rules, and the 2,000-listing index budget.
- **E2E (Playwright + axe):** home filters, listing rules, source disclosure,
  archive, tracker persistence, metadata, the freshness banner, the scheme
  register and record sheet, accessibility, and 375 px overflow.
- **CI:** `npm run check` (typecheck + unit + eval), `npm run build`, and
  `npm run test:e2e`.
