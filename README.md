<p align="center">
  <img src="docs/assets/logo.png" alt="Scholarship Tracker" width="380">
</p>

<p align="center">
  <strong>A short, checked list of scholarships for Pakistani students.</strong><br>
  No account, no ads, and every listing links to the official page it came from.
</p>

<p align="center">
  <a href="https://scholarships-pk.pages.dev"><img src="https://img.shields.io/badge/live-scholarships--pk.pages.dev-047857?style=flat-square" alt="Live site"></a>
  <a href="https://github.com/abduljawad-ai/scholarship-tracker/actions/workflows/ci.yml"><img src="https://github.com/abduljawad-ai/scholarship-tracker/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI"></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/abduljawad-ai/scholarship-tracker?style=flat-square&color=064e3b" alt="License"></a>
</p>

<p align="center">
  <a href="https://scholarships-pk.pages.dev">
    <img src="docs/assets/home.webp" alt="Scholarship Tracker home page: search, filters, and scholarship cards" width="900">
  </a>
</p>

**Live site:** <https://scholarships-pk.pages.dev>

## What it does

- Finds scholarships a Pakistani student can apply for: deadline, funding,
  eligibility, documents, and how to apply.
- Shows the official pages behind each listing, and the date it was last checked.
- Keeps a private application list in the browser. No login, no server copy, and a
  backup file the student controls.

## Why you can trust it

- **Official sources only.** A listing publishes only when every page behind it is
  on the provider's own site, a ministry, or a government portal.
- **Checked twice.** A second model reads the draft against the pages that were
  actually fetched, and drops any field it cannot support.
- **Missing stays missing.** No deadline reads "Not listed"; unknown funding reads
  "Not confirmed". Apply appears only when the cycle is open and a real apply link
  exists.
- **Sources are visible.** Every listing links to its official pages and says when
  it was last checked.

## Pages

| Page | What it does |
| --- | --- |
| Home | Search and filter open, upcoming, unconfirmed, and closed scholarships. |
| Listing | Requirements, timeline, funding, how to apply, and the source list. |
| My Applications | Saved scholarships, statuses, notes, and a backup file. |
| About | How sourcing, checking, and privacy work. |
| Unconfirmed | Leads found elsewhere. Pointers, not facts, and kept out of search. |

## Run it locally

Node 22 or newer. CI uses 24.

```bash
npm ci
npm run dev        # http://localhost:4321
```

Before a pull request:

```bash
npm run check      # types, unit tests, eval
npm run test:e2e   # browser and accessibility tests
```

## How it works

A small Cloudflare cron Worker starts the data pipeline at 03:17 PKT. The pipeline
researches one scholarship at a time, checks it, and commits what passed. Cloudflare
Pages then builds and publishes the site on every push to `main`, with no deploy
secret to rotate. Reading the site never needs an API key.

## Docs

- [Runbook](docs/runbook.md): deploy, rollback, troubleshooting
- [Architecture](docs/architecture.md): how the site and the data fit together
- [Design brief](docs/design-brief.md)
- [Security policy](SECURITY.md)

## Contributing

Corrections are welcome: a wrong deadline, a dead link, a provider page that
changed. Use **Report a problem** on a listing, or open an issue. Read
[AGENTS.md](AGENTS.md) before changing UI or data rules.

## License

MIT. See [LICENSE](LICENSE).
