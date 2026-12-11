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
- **Hosting is Cloudflare Workers** at
  `https://scholarships-pk.jawadabdul786110.workers.dev`. `.github/workflows/pages.yml`
  builds `dist/` and uploads it as Workers static assets (`wrangler.site.toml`).
  The main front door, `https://scholarships.jawadabdul786110.workers.dev`, is a
  small Worker (`front-door/`) that 301s to the canonical host; the two Pages
  projects are extra aliases. If the canonical host is ever blocked, only the
  front-door target changes. `pages.dev` is never the only copy because some Pakistani
  networks blackhole its edge ranges. is-a.dev rejected the registration (the site
  is not software-development related), and `scholarships.workers.dev` cannot
  exist because Cloudflare owns that zone and worker URLs need a worker name.
- **Freshness is visible.** `src/data/run-status.json` carries `mode` and
  `lastSuccessfulRun`. The banner is rendered at build time and re-evaluated in
  the browser, and it can be dismissed for the session.

## The data

| Path | Purpose |
| --- | --- |
| `src/data/programs/*.json` | Published scholarships. One file per program, one or more cycles. |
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
6. Commits each finished scholarship with a `[CF-Pages-Skip]` prefix so data
   commits do not trigger a deploy.

A run that publishes at least one program writes `run-status.json` with a fresh
timestamp and commits it, so the freshness banner moves forward. The site
publishes the day's data once, at 07:00 PKT, through the cron Worker in
`worker/`.

## Deploy

- **Site:** `.github/workflows/pages.yml` builds and uploads to Cloudflare Workers
  on pushes to `main` that are not data commits, and on the 07:00 schedule. It
  needs the `CLOUDFLARE_API_TOKEN` repository secret and fails loudly without it.
- **Front door:** the `scholarships` Worker in `front-door/` 301s every path to
  the canonical host. The `scholarships-pk` and `scholarship-tracker` Pages
  projects hold `_redirects` files with the same target; their Git builds stay
  paused.
- **Cron:** `worker/` dispatches the pipeline at 03:17 PKT and the site publish at
  07:00 PKT.
- **Runbook:** [docs/runbook.md](runbook.md) covers setup, rollback, and
  troubleshooting.

## Tests

- **Unit (Vitest):** schema validation, selectors, eligibility, filters,
  formatting, tracker, freshness, pipeline modules, and the 2,000-listing index
  budget.
- **E2E (Playwright + axe):** home filters, listing rules, source disclosure,
  archive, tracker persistence, metadata, the freshness banner, accessibility,
  and 375 px overflow.
- **CI:** `npm run check` (typecheck + unit + eval), `npm run build`, and
  `npm run test:e2e`.
