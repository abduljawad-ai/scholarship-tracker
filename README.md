<p align="center">
  <img src="docs/assets/logo.png" alt="Scholarship Tracker" width="380">
</p>

<p align="center">
  <strong>A short, checked list of scholarships for Pakistani students.</strong><br>
  No account, no ads, and every listing links to the official page it came from.
</p>

<p align="center">
  <a href="https://scholarships.jawadabdul786110.workers.dev"><img src="https://img.shields.io/badge/preview-live-047857?style=flat-square" alt="Preview site"></a>
  <a href="https://github.com/abduljawad-ai/scholarship-tracker/actions/workflows/ci.yml"><img src="https://github.com/abduljawad-ai/scholarship-tracker/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI"></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/abduljawad-ai/scholarship-tracker?style=flat-square&color=064e3b" alt="License"></a>
</p>

<p align="center">
  <a href="https://scholarships.jawadabdul786110.workers.dev">
    <img src="docs/assets/home.webp" alt="Scholarship Tracker home page: search, filters, and scholarship cards" width="900">
  </a>
</p>

> **Main address:** `https://scholarships.jawadabdul786110.workers.dev` — a stable front door that permanently redirects to the running host, `https://scholarships-pk.jawadabdul786110.workers.dev`. If the running host is ever blocked, repoint the front door and every shared link keeps working. `https://scholarships-pk.pages.dev` is a second alias.

## What it does

- Lists scholarships that a Pakistani student can actually apply for, with the
  deadline, funding, eligibility, documents, and how to apply.
- Shows the official pages each listing was built from and when it was last
  checked, so a reader can verify every fact.
- Keeps a private application list in the browser. No login, no server copy,
  and a backup file the student controls.

## Why you can trust it

- **Official sources only.** A program publishes when every page behind it is on
  the provider's own site, a ministry, or a government portal. Aggregators are
  for discovery, never for facts.
- **Verified per scholarship.** A second model checks the draft against the
  pages the research session read and drops any field it cannot support.
- **Missing stays missing.** An unknown deadline reads "Not listed"; unknown
  funding reads "Not confirmed". Apply appears only for an open or upcoming
  cycle with a real apply URL.
- **Freshness is visible.** Every page shows the last successful check, and a
  closed cycle stays in the archive with no Apply button.

Unconfirmed leads are kept separate on the [leads page](https://scholarships.jawadabdul786110.workers.dev/leads/).
They are pointers, not facts: no deadline, no amount, and never an Apply button.

## Pages

| Page | What it does |
| --- | --- |
| **Home** | Search, filter, and browse open, upcoming, unconfirmed, and closed scholarships. |
| **Listing** | Eligibility, documents, timeline, funding, how to apply, and the source list. |
| **My Applications** | On-device statuses, notes, deadline countdowns, and export/import. |
| **About** | How sourcing, verification, privacy, and independence work. |
| **Unconfirmed** | Leads found elsewhere, clearly labelled and excluded from search and the sitemap. |

## Stack

- [Astro](https://astro.build) 7, static output, TypeScript strict, Zod schemas
- Hand-written CSS with design tokens and page-level styles
- Vitest for unit tests; Playwright and axe-core for browser and accessibility tests
- GitHub Actions for CI and the data pipeline; GitHub Pages for hosting
- Cloudflare Workers for the daily clock and, until the switch, the old hostnames

## Run it locally

Node 22 or newer (CI uses 24).

```bash
npm ci
npm run dev        # http://localhost:4321
```

Before a pull request:

```bash
npm run check      # typecheck + unit tests + eval
npm run test:e2e   # browser and accessibility tests
```

## Project layout

```text
src/                Astro pages, components, styles, and client scripts
src/data/           Published programs, unconfirmed leads, run status
scripts/pipeline/   Research, verify, and publish pipeline
pipeline/           Resume state, research records, prompts, fixtures
tests/              Unit and browser tests
worker/             Cloudflare cron Worker (pipeline and publish clock)
docs/               Runbook, architecture, design brief, design review
```

## How the data updates

A Cloudflare cron Worker dispatches the pipeline at **03:17 PKT** and the publish
workflow at **07:00 PKT**. The pipeline researches and verifies one scholarship
at a time, commits what passed, and records the run. The site then builds from
those JSON files. Reading the site never needs an API key.

## Documentation

- [Deployment and operations runbook](docs/runbook.md)
- [Architecture and data model](docs/architecture.md)
- [Design brief](docs/design-brief.md)
- [Security policy](SECURITY.md)

## Contributing

Corrections are welcome, especially a wrong deadline, a dead link, or a provider
page that changed. Use **Report a problem** on any listing or open an issue.
Read [AGENTS.md](AGENTS.md) before changing UI or data rules; the trust rules are
not optional.

## License

MIT. See [LICENSE](LICENSE).
