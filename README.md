<p align="center">
  <img src="docs/assets/logo.png" alt="Scholarship Tracker" width="420">
</p>

<p align="center">
  <strong>Find a scholarship you can actually apply for.</strong><br>
  A free, checked list of scholarships for Pakistani students.<br>
  Every listing is built from official pages, shows its sources, and says when it was last checked.
</p>

<p align="center">
  <a href="https://scholarships.is-a.dev"><img src="https://img.shields.io/badge/live-scholarships.is-a.dev-064e3b?style=flat-square" alt="Live site"></a>
  <a href="https://github.com/abduljawad-ai/scholarship-tracker/actions/workflows/ci.yml"><img src="https://github.com/abduljawad-ai/scholarship-tracker/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI"></a>
  <a href="https://github.com/abduljawad-ai/scholarship-tracker/actions/workflows/pages.yml"><img src="https://github.com/abduljawad-ai/scholarship-tracker/actions/workflows/pages.yml/badge.svg?branch=main" alt="Publish site"></a>
  <img src="https://img.shields.io/badge/Astro-7-BC52EE?style=flat-square&logo=astro&logoColor=white" alt="Astro 7">
  <img src="https://img.shields.io/badge/GitHub%20Pages-live-222?style=flat-square&logo=github&logoColor=white" alt="GitHub Pages">
  <img src="https://img.shields.io/badge/Node-24-5FA04E?style=flat-square&logo=nodedotjs&logoColor=white" alt="Node 24">
  <a href="LICENSE"><img src="https://img.shields.io/github/license/abduljawad-ai/scholarship-tracker?style=flat-square&color=064e3b" alt="License"></a>
</p>

<p align="center">
  <a href="https://scholarships.is-a.dev">
    <img src="docs/assets/home.webp" alt="Scholarship Tracker home page — search, filters, and verified scholarship cards" width="900">
  </a>
</p>

## Why this exists

Most scholarship lists are copied from other lists. Deadlines are wrong, links 404, and nobody says where the information came from. This project starts from the provider's own pages instead, keeps one listing per scholarship, and shows the reader exactly what it was built from.

It is free, has no account, and keeps the application tracker in the browser. It is made for students in Pakistan, with a focus on Sindh.

## What you get

<table>
<tr>
<td width="50%" valign="top">
  <img src="docs/assets/icons/shield-check.svg" width="22" alt="">&nbsp; <strong>Checked, not scraped</strong><br>
  A scholarship publishes only after its facts are checked against official pages. A missing deadline stays “Not listed” — it is never guessed.
</td>
<td width="50%" valign="top">
  <img src="docs/assets/icons/book-open.svg" width="22" alt="">&nbsp; <strong>Sources you can open</strong><br>
  Every listing carries the pages it was built from and the date each page was last checked.
</td>
</tr>
<tr>
<td width="50%" valign="top">
  <img src="docs/assets/icons/smartphone.svg" width="22" alt="">&nbsp; <strong>Built for a cheap phone</strong><br>
  Server-rendered pages, small payloads, and filters that work without JavaScript.
</td>
<td width="50%" valign="top">
  <img src="docs/assets/icons/lock.svg" width="22" alt="">&nbsp; <strong>No account, no tracking</strong><br>
  Saved applications live in your browser. Export or import them as a backup whenever you want.
</td>
</tr>
</table>

## Pages

| Page | What it does |
| --- | --- |
| **Home** | Search, filter by study level, country, funding, and deadline, then sort and browse checked scholarships. |
| **Listing** | Eligibility, documents, timeline, funding, how to apply, and one source list per scholarship. |
| **Archive** | Closed cycles, kept for reference and clearly labelled. No Apply button. |
| **My Applications** | On-device statuses, notes, deadline countdowns, and export/import. |
| **About** | How sourcing, verification, privacy, and independence work. |
| **Leads** | Unverified pointers, marked `noindex`, with no deadline or Apply button. |

## How the data is trusted

- **Official provenance is the gate.** A program publishes only when every page it was researched from is on an official host, or is clearly linked from one. News sites and aggregators are discovery only.
- **Verification is per scholarship.** A second model checks the draft against the pages the research session read and passes or drops each field. A field that does not pass stays missing.
- **Missing stays missing.** An unknown deadline reads “Not listed”; unknown funding reads “Not confirmed”. Apply appears only for an open or upcoming cycle with a real apply URL.
- **Freshness is visible.** The site shows the last successful check and warns when the data is stale.

## Stack

- [Astro](https://astro.build) 7 — static output, server-rendered pages
- Tailwind CSS v4 with a token-based design system
- TypeScript strict, Zod schemas for listing data
- Vitest for unit tests; Playwright + axe-core for browser and accessibility tests
- GitHub Pages for hosting, on the custom domain `scholarships.is-a.dev`
- GitHub Actions for CI, deployment, and the data pipeline

## Run it locally

```bash
npm ci
npm run dev        # http://localhost:4321
```

Build and verify:

```bash
npm run typecheck
npm test
npm run build
npm run test:e2e
```

Node 24 is what CI and the deploy use.

## Project layout

```text
src/
  components/      Astro components (cards, filters, sources, tracker)
  data/programs/   Published scholarship JSON, validated on every build
  data/leads/      Unverified pointers (noindex, never in search)
  lib/             Schema, selectors, filters, freshness, tracker logic
  pages/           Home, listing, archive, leads, about, 404
  styles/          Design tokens and page styles
public/            Flags, icons, fonts, manifest, robots.txt
scripts/pipeline/  Research, verify, and publish pipeline
pipeline/          Pipeline state, research records, fixtures
tests/             Unit and Playwright tests
worker/            Cloudflare cron Worker (pipeline + deploy clock)
worker-site/       Cloudflare Worker that 301s the old hostnames
docs/              Runbook, design docs, screenshots
```

## Contributing

Issues and corrections are welcome — especially a wrong deadline, a dead link, or a provider page that changed. Use the **Report a problem** link on any listing, or open an issue.

Before a pull request:

```bash
npm run check      # typecheck + unit tests + eval
npm run test:e2e   # browser and accessibility tests
```

- Never commit API keys or personal data. Copy `.env.example` to `.env` for a local pipeline run.
- Read [AGENTS.md](AGENTS.md) before changing UI or data rules. The trust rules are not optional.
- Keep data changes in `src/data/programs/` and run the schema validation.

## Documentation

- [Deployment and operations runbook](docs/runbook.md)
- [Design brief](docs/design-brief.md)
- [Design review rubric](docs/design-review.md)
- [Architecture and data model](docs/architecture.md)

## License

MIT. See [LICENSE](LICENSE).

---

<p align="center">
  <a href="https://scholarships.is-a.dev">Website</a> ·
  <a href="https://scholarships.is-a.dev/about/">About</a> ·
  <a href="https://github.com/abduljawad-ai/scholarship-tracker/issues/new?title=Correction%20or%20problem">Report a problem</a> ·
  <a href="https://github.com/abduljawad-ai/scholarship-tracker">Source</a>
</p>
