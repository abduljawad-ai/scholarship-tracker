# Deployment and operations runbook

This is a static site. There is no server, database, or runtime secret in the public
app: Cloudflare Pages serves the files produced by `npm run build` from `dist/`.

- **Hosting:** Cloudflare Pages, project `scholarships-pk` (free plan)
- **Canonical URL, permanent:** `https://scholarships-pk.pages.dev`
- **Mirror host:** none right now. The stale `workers.dev` copy and the second Pages project were deleted on 2026-12-15.
- **Signpost:** the deleted `scholarships-pk.<account>.workers.dev` address still lives in old bookmarks and in cached copies of the door, so a tiny Worker now answers it with a redirect to the front door and nothing else (`wrangler.signpost.toml`, `worker/signpost.ts`). It serves no site, so it cannot go stale. `wrangler.site.toml` still recreates a full Worker copy by hand if a second self-hosted address is ever needed.
- **Publishing:** Cloudflare Pages Git integration — builds `main` on every push
- **Deploy secret:** none. That is deliberate; see below.
- **Health check:** `.github/workflows/pages.yml` (daily, dispatched by `worker/`)
- **Source:** GitHub repository, production branch `main`
- **Build:** `npm run build`, output `dist`, Node 24 (`NODE_VERSION` on the Pages project)
- **Data:** `src/data/programs/*.json`, validated by `src/lib/schema.ts` on every build
- **Data status:** `src/data/run-status.json` (`sample` or `live` + last successful run)

**No deploy token exists.** Pushes to `main` are built and published by Cloudflare
Pages itself, so there is no `CLOUDFLARE_API_TOKEN` to expire, leak, or forget. A
missing token is exactly how the site went stale for six days in December 2026;
the publishing path was rebuilt so that failure mode is gone. `.github/workflows/ci.yml`
still gates quality on the same push, and a build that fails schema validation
stops the Pages deploy before anything goes live.

**`https://scholarships-pk.pages.dev` is the permanent address.** It is set in
`astro.config.mjs`, `public/robots.txt`, and `tests/unit/canonical.test.ts`, and a
test fails if the three ever disagree. Nothing else needs to change when the host
does: to move the site to a custom domain later, add it to the same Pages project
and update those three files together. Any mirror host serves a full copy with the
same canonical tag, so every copy points search engines at the one address.

Two facts worth keeping: `pages.dev` is a Cloudflare subdomain, so the project and
account must not be deleted; and is-a.dev rejected the registration (the site is
not software-development related), while `scholarships.workers.dev` cannot exist
because Cloudflare owns that zone and a worker URL is
`<worker-name>.<account-subdomain>.workers.dev`.

## One-time setup (owner)

1. Connect the repository to a Cloudflare Pages project named `scholarships-pk`
   (already done). Settings: production branch `main`, build command
   `npm run build`, output `dist`, `NODE_VERSION=24`. Git integration must stay
   enabled for both production deployments.
2. Nothing else. There is no Cloudflare secret. The deployment switches
   (`deployments_enabled` and `production_deployments_enabled`) are the entire
   publishing configuration; if both are off, pushes build nothing and the site
   silently freezes — that is the setting to check first when the live site is
   older than `main`.
3. **Expected:** `/`, a listing page, `/about/`, `/my-applications/`,
   `/sitemap-index.xml`, and `/robots.txt` return 200 on the canonical origin,
   and an unknown path returns 404. `.github/workflows/pages.yml` asserts exactly
   this once a day.

To publish by hand, push a commit, or use **Retry deployment** on the latest
build in the Pages dashboard. To republish the fallback Worker host:

```bash
npm ci
npm run check
npm run build
npx wrangler deploy --config wrangler.site.toml
```

### Production origin

| File | Value |
| --- | --- |
| `astro.config.mjs` | `const site = 'https://scholarships-pk.pages.dev'` |
| `public/robots.txt` | `Sitemap: https://scholarships-pk.pages.dev/sitemap-index.xml` |
| `tests/unit/canonical.test.ts` | the same origin, guarded by a test |

All must share one origin. Never use a per-deployment URL
(`<hash>.scholarships-pk.pages.dev`).

### Headers

`public/_headers` is applied by Cloudflare Pages as-is: security headers on
`/*` and immutable caching on `/_astro/*`. No dashboard configuration is needed.

### Never delete the live Pages project

Never delete `scholarships-pk`: the name is globally unique, and releasing it would
let someone publish a fake scholarship page on a URL that has been shared. The old
`scholarship-tracker-6wv.pages.dev` project was deleted on 2026-12-15 for exactly
the opposite reason: it served a stale copy of the site that readers could still
reach.

## Daily timeline (Asia/Karachi)

The Worker in `worker/` owns two cron triggers. GitHub's schedule stays as a
backup, not as the primary clock.

| Time | Cron (UTC) | Actor | Action |
| --- | --- | --- | --- |
| 03:17 | `17 22 * * *` | Worker | Dispatch `pipeline.yml` via the GitHub API |
| 03:00–05:45 | GitHub schedule | Backup | Later slots exit in seconds once a run has succeeded that day |
| as committed | Pipeline | Commit | Each data commit pushes to `main`, and Pages builds it |
| 07:00 | `0 2 * * *` | Worker | Dispatch `pages.yml`, the daily health check |
| 07:00 | `0 2 * * *` | GitHub schedule | Backup: `pages.yml` also runs on a GitHub schedule if the Worker is missing or late |

The site is live as soon as the day's data commits land, usually around 03:20.
The 07:00 slot no longer publishes; it verifies the canonical origin is serving
the expected contract. Worker setup and deployment steps are in `worker/README.md`.

### Secrets and hooks

- `GITHUB_TOKEN` (Worker secret): a fine-grained token with **Actions: write**
  on this repository only.
- `GITHUB_REPO` (Worker secret): `owner/repo`.
- No GitHub repository secret is required. Publishing uses the Pages Git
  integration, so `CLOUDFLARE_API_TOKEN` is gone from this repo by design. Do not
  add it back; if a workflow starts requiring a deploy token, the Git integration
  has been switched off instead.
- `[CF-Pages-Skip]` is still written as the prefix of pipeline commit subjects.
  It no longer suppresses a deploy (Pages cannot read commit messages) and is kept
  only as a marker in the history.

The old `DEPLOY_HOOK_URL` Worker secret is no longer used.

### Stale copies are deleted, not paused

`scholarship-tracker-6wv.pages.dev` and `scholarships-pk.jawadabdul786110.workers.dev`
were removed on 2026-12-15. Both served a build from before the brand change, and
readers reached them because the addresses had been shared. A paused copy is still a
reachable copy: delete it instead. To remove a Pages project, delete its deployments
first (`wrangler pages deployment delete`, or the dashboard); Cloudflare refuses to
delete a project that still has them.

## Preview and production behaviour

- Every push to `main` publishes production: Cloudflare Pages builds the branch
  and swaps the live deployment.
- Pull requests run CI but do not create a preview deployment
  (`preview_deployment_setting` is irrelevant to production). To review a branch,
  run `npm run dev` or `npm run preview` locally.
- GitHub Actions runs typecheck, unit tests, the eval replay, the production
  build, and Playwright end-to-end tests on every push and PR.

## Rollback

Every publish is an immutable Pages deployment, so rollback needs no rebuild.

1. **Site:** Cloudflare dashboard → **Workers & Pages** → `scholarships-pk` →
   **Deployments** → pick the last good build → **Rollback**.
2. **Fallback host:** `npx wrangler deployments list --config wrangler.site.toml`,
   then roll back to the previous version.
3. **Expected:** the canonical origin serves the older build immediately.
4. Verify `/`, one listing page, `/archive/`, and `/sitemap-index.xml`.
5. Fix forward on `main`; do not delete versions, because they are the rollback
   history.

If a bad **data** change was published, revert the commit that changed
`src/data/programs/` and push. The next deploy builds from the corrected data.
Do not hand-edit generated files in `dist/`.

## Manual verification checklist

Run these from a clean checkout:

```bash
npm ci
npm run typecheck
npm test
npm run eval
npm run build
npm run test:e2e
npm run design:shots
```

Expected results:

- [ ] `npm run typecheck` — 0 errors, 0 warnings
- [ ] `npm test` — all unit tests pass
- [ ] `npm run eval` — 4 golden fixtures pass
- [ ] `npm run build` — succeeds, writes `dist/`, creates `sitemap-index.xml`
- [ ] `npm run test:e2e` — all Playwright tests pass on the dedicated port 4322
- [ ] `npm run design:shots` — 27 screenshots at 360/768/1440, 1024 px overflow checks, and dark mode
- [ ] `npm run preview -- --port 4321` — `/` shows the demo-data banner and cards
- [ ] `/listing/chevening-pakistan/` — sources, last-verified dates, and Apply rules render
- [ ] `/archive/` — only closed cycles, `Closed` badge, no Apply buttons
- [ ] `/my-applications/` — empty state, then save/export/import/remove works
- [ ] `/about/` — sourcing, verification labels, privacy, and disclaimer are visible
- [ ] `/does-not-exist/` — returns 404 with links to the home page and archive
- [ ] `/sitemap-index.xml` and `/robots.txt` — 200 and the real origin
- [ ] 375 px wide — no horizontal scroll; axe reports no serious or critical issues
- [ ] Browser console — no errors

### Local check recorded on 2026-11-28

- `npm run typecheck`: 0 errors, 0 warnings (99 files)
- `npm test`: 26 files, 260 tests passed
- `npm run eval`: 4 golden fixtures passed
- `npm run build`: 14 pages, sitemap created
- `npm run test:e2e`: 85 passed, 1 skipped (the banner test skips when data is fresh)
- `npm run design:shots`: 45 checks — screenshots at 360/768/1440, 1024 px overflow,
  dark mode, and a 44 px minimum on every standalone target
- Local preview: home, listing, archive, about, My Applications, sitemap, and robots
  returned 200; an unknown path returned 404
- Cloudflare deployment: **live** at `https://scholarships-pk.pages.dev` (Cloudflare Pages, Git builds). The hand-deployed `workers.dev` fallback was deleted on 2026-12-15 because it served a stale build.

### First live run recorded on 2026-11-28 (pre-agentic pipeline)

This records the old sequential pipeline, kept so the failure mode is not lost. The
router, backoff, and monitor-first ordering described here still exist.

The first scheduled run (`46123512632`) paused after three sources: Groq answered
429 with a nine-second token-per-minute limit and no `Retry-After` header. The
router cooled the only provider down for fifteen minutes, so the run stopped.
The retry fix (`#8`) reads the wait from the provider message, retries short
waits in place, and checks monitor sources before any AI work.

The resumed run (`46124152331`) completed in 2m52s and committed `aa73a84`:

- Checked 6, published 4 (`daad-epos`, `sindh-endowment-fund`,
  `sindh-matric-scholarship`, `turkiye-burslari`), unchanged 2
- Failed 0, paused 0, unhealthy 0, review 0
- 3 discovery candidates queued in `pipeline/candidates.json`, none published
- `run-status.json` moved to `mode: "live"` because the gate held: `checked > 0`,
  zero failures, zero unhealthy sources, not a dry run

What that run could not show, and why: with Groq alone every deadline stayed
`provisional`, so none rendered as a date and no Apply button appeared; funding and
eligibility stayed behind the "not confirmed" panel because the robot did not extract
them. The agentic pipeline replaced both limits: a research session reads the page,
and a verifier from a different key passes or drops each field.

## Freshness and the demo banner

`src/data/run-status.json` controls the site-wide banner:

```json
{ "mode": "sample", "lastSuccessfulRun": null }
```

- `sample` — the banner always says “Demo data — automated updates are not
  connected yet.” Keep this until the daily automation is actually running.
- `live` — the banner is hidden when `lastSuccessfulRun` is 36 hours old or newer;
  otherwise it says “Data last updated … — refresh may be delayed.”
- `lastSuccessfulRun` must be a real ISO timestamp written after a successful run.
  Never set it by hand to make the banner disappear.

The banner is dismissible per browser session and appears on every page.

## Daily data pipeline

The robot runs on GitHub Actions. Each scholarship gets its own reasoning agent: it
fetches and reads official pages, decides what to search or fetch next, compacts its
notes, and returns a structured draft. A second model verifies that draft against the
pages the session actually read. Only the fields it passes are published. Every
finished scholarship is committed on its own, so a crashed or budget-stopped run
keeps its progress.

- **Workflow:** `.github/workflows/pipeline.yml`
- **Schedule:** `*/15 22,23,0 * * *` UTC, i.e. every 15 minutes from 03:00 to
  05:45 Pakistan time. GitHub's shared cron delays or drops runs (this repo has
  seen 8-19h delays), so the window is repeated instead of relying on one slot.
  The first slot that succeeds marks the day done and the later slots exit in
  seconds; every slot finishes before 07:00 PKT.
- **Manual run:** GitHub → **Actions** → **Data pipeline** → **Run workflow**
- **Job timeout:** 45 minutes, one orchestrator run (there is no segment loop)
- **Run budget:** `PIPELINE_RUN_BUDGET_MS=2100000` (35 minutes); a session still
  running when it expires is paused and resumes next run
- **Reports:** `pipeline/runs/<runId>.json`, uploaded as the `pipeline-reports` artifact
- **Audit trail:** `pipeline/research/<programId>.json`, one file per scholarship
- **Commits:** one per finished scholarship, pushed immediately (`PIPELINE_PUSH=1`)
- **Discovery:** every run starts by searching for scholarships the registry does not
  list — provider index pages, sitemaps and feeds, plus a web search API filtered to
  official hosts. Findings are queued in `pipeline/candidates.json` and then researched,
  verified and published under the same official-host rules as everything else. Bounded
  to 2 rounds, 12 queries and 40 fetches per run so it cannot eat the research budget.
  Before research, a candidate that repeats a published program is settled: provider
  acronyms are expanded (UNSW, HEC, BISP, UBC, NUS, KAUST, DAAD) and common names are
  stemmed (Chinese/China, Pakistani/Pakistan), so a second page for a listed award cannot
  publish as a new program. A discovered draft is refused when it has no level, stage,
  grade, funding type or named benefit, and when every dated cycle closed more than a
  year ago. A date alone is not evidence of a scholarship.

A manual dispatch always checks out `main`, so a feature branch can never publish data.

The workflow is **disabled** until the first two clean manual runs:

```bash
gh workflow disable "Data pipeline"
gh workflow enable "Data pipeline"
```

### How one scholarship is researched

`scripts/pipeline/agent/session.ts` runs one session per seed:

1. The agent gets the seed's official URL, its allowed hosts, and, on a resume, its
   saved notes.
2. Each turn returns compacted notes plus one next action: `fetch` a URL, `search` a
   query, or `finish` with a draft.
3. `fetch` is robots-checked, cached, truncated to an 8,000-character observation, and
   accepts HTML, PDF, and image pages. `search` is filtered to the seed's official
   hosts, so a result can point at the provider but cannot become a quiet second source.
4. On `finish`, the session keeps only facts whose support quote appears in a page the
   session actually read. Unsupported facts are stripped before the draft leaves the
   agent.
5. The draft, the source notes, the page hashes, and the token counts are written to
   `pipeline/research/`.

Default per-session budget: 12 turns, 6 fetches, 3 searches, 200k input tokens, 40k
output tokens. A second attempt in the same run gets one turn: enough for a provider
blip, not enough to burn a day's quota.

### Verification is per scholarship

`scripts/pipeline/verifier.ts` asks a reasoning model to check a draft against the
excerpts the session read, and to return `passedFields` plus optional fixes. Only
passed fields survive into `src/data/programs/<id>.json`; everything else stays null.
A scholarship whose draft passes no field at all fails and publishes nothing.

- **Groq never verifies.** It is the primary extractor and must not check its own work.
- The verifier prefers Cloudflare or OpenRouter, then a Gemini key from a different
  project. When the only available verifier shares a provider and project with the
  researcher, the run reports a `same-provider-key` warning rather than claiming an
  independence it does not have.
- With no verifier at all, the run reports `no-verifier` and publishes nothing for that
  scholarship.
- Warnings appear in the report and in the job summary under `### Warnings`.

### Provenance, sources, and what publishes

Routing is host-based, not score-based:

| Destination | When | Where it goes |
| --- | --- | --- |
| Program | Every page is on an official host, or clearly linked from one | `src/data/programs/`, published |
| Lead | A recognised body or publication, not the provider itself | `src/data/leads/`, the Unconfirmed shelf |
| Rejected | Aggregator, unknown or social host, or a non-HTTPS URL | `pipeline/candidates.json` audit trail only |

A published program carries one page-level `sources` list (URL, title, `lastVerified`).
There is no per-fact URL, no evidence quote, and no trust score. The listing shows the
list behind a single "Where this comes from (N)" disclosure.

Missing values stay missing:

- A cycle with no confirmed deadline stores `dates.deadline: null` and renders exactly
  “Not listed”.
- An unknown funding type renders “Not confirmed”.
- Apply appears only for an `open` or `upcoming` cycle whose `apply.url` is a real URL.

Closed cycles stay in the archive with no Apply button. Cycles merge by `cycleId`, so a
new intake is appended and history is never overwritten.

### Images and scanned PDFs (vision)

Some official announcements exist only as a poster, a screenshot, or a scanned PDF with
no text layer. When a fetched page is a raster image (JPEG/PNG/WebP) or a PDF whose text
layer is empty, the robot reads it with a **vision model** (Gemini, then Cloudflare)
instead of failing the short-page guard.

An image has no text to quote, so the model's **transcription** becomes the page text the
session reasons over. The same verifier then checks the draft against that excerpt, and a
read that fails adds a warning instead of throwing. A fact the verifier cannot support is
dropped, never guessed.

GitHub emails the repository owner when a scheduled workflow fails, so no extra alert
service is needed.

### Source modes

Every entry in `pipeline/sources.json` has a `mode`:

| Mode | Use it for | What the robot does |
| --- | --- | --- |
| `extract` | A page with a machine-readable cycle (dates, apply link, guide) | Runs a research session, verifies the draft, and publishes to `src/data/programs/` |
| `monitor` | An official page with no reliable cycle structure | Fetches and hashes the page only. A change adds a **review needed** item; nothing is published |

Use `monitor` rather than guessing a cycle from prose. A monitor source keeps its last
curated cycle in `src/data/` and never invents a deadline. The heavy run's seed scope
only includes `extract` sources, so monitor sources are never researched.

A monitor source pointed at a bare portal root (for example `https://www.uok.edu.pk/`) is
usually a login or landing page. Prefer a public notices URL in `indexUrls`, and read the
run report: it warns once per bare-root monitor source so the blind spot is visible rather
than silent.

### Commits per scholarship

`scripts/pipeline/commit.ts` serializes git, so parallel sessions cannot race. Each
finished scholarship is one commit staging three files:

- `src/data/programs/<programId>.json`
- `pipeline/research/<programId>.json`
- `pipeline/state.json`

Commits are rebased and pushed with bounded retries. A dry run never runs git.

- Locally the default is to commit and **not** push; `--push` opts in.
- In CI, `PIPELINE_PUSH=1` pins each commit onto `origin/main`.
- A failed commit is reported on that session and does not stop the others.

### State, resume, and the freshness re-check

`pipeline/state.json` is the checkpoint. `state.sessions` holds one record per
scholarship, keyed by `programId` (or by `seedId` before a program exists):

| Field | Meaning |
| --- | --- |
| `status` | `pending`, `researching`, `verifying`, `published`, `failed`, `paused` |
| `verification` | `passed`, `partial`, `failed`, or null |
| `notes`, `sources`, `sourceHashes` | what the session learned and read |
| `attempts`, `turns`, `fetches`, `searches`, tokens | cumulative spend across runs |

A `paused`, `researching`, or `verifying` session resumes from its notes with a fresh
bounded budget. A `published` session is re-researched fresh.

A published scholarship is skipped only when all three hold:

1. Every key page still hashes to the stored value. The re-check fetches at most four:
   the official page, the apply page, and two sources that rotate by day.
2. The session is younger than `PIPELINE_RECHECK_DAYS` (7) for an open or upcoming
   program, or `PIPELINE_RECHECK_CLOSED_DAYS` (30) when every cycle is closed.
3. No active deadline falls within `PIPELINE_RECHECK_NEAR_DAYS` (30).

A failed key-page fetch blocks the skip (`recheck-failed`), so a page that now returns
403 is researched rather than trusted. Use `--force-research` to ignore the re-check.

Sessions that finished more than 35 days ago are pruned; paused ones are kept.

### Scheduler and rate limits

`scripts/pipeline/scheduler.ts` leases keys; it does not poll them. Each session leases
one key exclusively and keeps it for every turn. When a call fails with a quota or auth
error the session releases that key, cools it down, and leases the next one.

- Windows are per group: a sliding 60-second window for RPM and TPM, and a persisted day
  total for RPD and TPD.
- When nothing has capacity the scheduler sleeps until the earliest window opens, up to
  `PIPELINE_LEASE_WAIT_MS`.
- A request larger than a group's TPM raises `RequestTooLargeError`; the session shrinks
  the observation and output first, then tries a provider whose TPM can hold it.
- `PIPELINE_DAILY_CALL_LIMIT` is the operator's own ceiling across every key, not a
  vendor quota. A run that reaches it pauses sessions instead of failing them.

`npm run keys -- limits` prints the effective table: RPM, RPD, TPM, TPD, scope, and
whether each row is the built-in default or an env override.

The built-in Gemini row is a conservative starting point, not a published fact. When you
know the real numbers, set `GEMINI_RPM`, `GEMINI_RPD`, `GEMINI_TPM`, and `GEMINI_TPD`. The
same four variables exist for `GROQ_`, `CLOUDFLARE_`, and `OPENROUTER_`.

**One key per project.** The scheduler groups Gemini keys by project, but it only learns
the project id when a provider reports one in an error. Two keys in the same project
therefore look like two groups while sharing one real quota. Put one key per Google
project, or lower `GEMINI_RPM` until the accounting matches reality.

### Groq key policy and rotation

Groq limits apply at the organization level: keys in one organization share
30 RPM, 1,000 requests per day, 8,000 tokens per minute, and 200,000 tokens per
day for `openai/gpt-oss-120b`. The vendor page also calls these Developer-plan
base limits, so treat them as observed, not guaranteed.

Groq's acceptable-use policy forbids "beyond published parameters, rate limits,
or use limitations, including by registering multiple accounts or orchestrating usage between multiple organizations"
(<https://console.groq.com/docs/legal/ai-policy>).

- **One organization only.** Multiple keys in it are for revocation resilience,
  not throughput. Before a full run, remove every other organization's key from
  the repository secrets and from `.env`, so the router cannot rotate across
  organizations. Do not create accounts or organizations for quota. For
  capacity, use the Groq Developer plan or Cloudflare Workers AI.
- **Verification never uses Groq.** It stays a second-provider task.

How to rotate a key:

1. Create the replacement key in the same organization/project. For Gemini, use
   an **active** project; a new key in a suspended project will not help.
2. Put it in `.env` and run `npm run keys -- check --live`.
3. Update the GitHub secret without shell history:

   ```bash
   read -rsp "New key: " NEW_KEY; echo
   printf '%s' "$NEW_KEY" | gh secret set GEMINI_API_KEY_2
   unset NEW_KEY
   ```

4. Run `npm run keys -- status`. A changed secret resets the stored cooldown or
   disabled state automatically.
5. Revoke the old key at the vendor only after the replacement passes a check
   and a run. Gemini's docs say not to delete the old key until the new one is
   active.
6. Do not rotate while a workflow is queued or running; GitHub reads secrets at
   queue time.

How to retire a label: `gh secret delete GEMINI_API_KEY_3`, remove it from
`.env`, and run `npm run keys -- status`. The state keeps its history; the key
shows as not configured.

Search-provider keys rotate the same way but have no `keys` CLI row: replace
`BRAVE_API_KEY`, `TAVILY_API_KEY`, or `EXA_API_KEY_<n>` in `.env` and in the
repository secret, then run one search-enabled pass to confirm. Brave and
Tavily are single-account; Exa is one key per consenting account. Exa's limits
are account-wide ($10/month credits, 10 QPS team-wide), Tavily's free plan is
1,000 credits/month, and Brave publishes no free query count. Do not create
accounts to add quota.

### Key inventory (recorded 2026-12-01)

This is a snapshot, not live truth. `npm run keys -- status` is the live source.

| Provider | Label | Health |
| --- | --- | --- |
| Gemini | `gemini:2` | working |
| Gemini | `gemini:3`, `gemini:5`, `gemini:7` | suspended projects |
| Gemini | `gemini:4` | deleted service account |
| Gemini | `gemini:6` | free tier unavailable |
| Gemini | `gemini:1`, `gemini:8` | untested |
| Groq | `groq:1`, `groq:2`, `groq:5`, `groq:6`, `groq:7`, `groq:8` | organization visible |
| Groq | `groq:3`, `groq:4` | unknown until checked |

Secrets present at that time: `GEMINI_API_KEY_1..8`, `GROQ_API_KEY_1..8`,
`EXA_API_KEY_1..4`, `TAVILY_API_KEY`. Add Cloudflare before relying on an
independent verifier.

### Run the pipeline manually

Preflight:

```bash
npm run keys -- limits
npm run keys -- status
npm run keys -- check --live
```

Dry run — it fetches and reasons, writes no data, state, or commit, and spends two
sessions:

```bash
./scripts/run-pipeline-full.sh --dry-run --no-checks --max-seeds 2
```

Live run over every active source, with per-scholarship commits and no push:

```bash
./scripts/run-pipeline-full.sh --profile boost
```

Wrapper flags (each also exists on `npm run pipeline --`):

| Flag | Default | Meaning |
| --- | --- | --- |
| `--seed-scope known\|backlog\|all` | `known` dry/steady, `all` boost | Published programs, unlinked `extract` sources, or both |
| `--max-seeds N` | 2 dry, 20 steady, 1000 boost | Queue cap (`--max-items` still works as an alias) |
| `--concurrency N` | 2 | Parallel sessions |
| `--run-budget-ms N` | 2100000 | Stop and checkpoint after N ms |
| `--no-commit` | off | Write data, commit nothing |
| `--push` | off | Push each commit to `origin/main` |
| `--force-research` | off | Ignore the freshness re-check |
| `--no-discovery` | off | Do not queue discovery candidates |
| `--source ID` | – | One registry source |

The wrapper runs `npm run check` first unless `--no-checks` is given.

After a live run, read `pipeline/runs/<runId>.json` and `git log --oneline -20`.
Per-scholarship commits are the audit log; do not squash them. `src/data/run-status.json`
flips only through `setRunStatusLive`; never edit it.

Rollback: `git revert <sha>`. If one key is the cause, `npm run keys -- reset <label>`.

### Profiles

| Budget | steady | boost |
| --- | --- | --- |
| Operator daily AI-call ceiling | 180 | 300 |
| Discovery rounds / queries / fetches / candidates | 3 / 18 / 40 / 10 | 5 / 30 / 60 / 16 |
| Search queries / fetches | 12 / 20 | 20 / 30 |

`steady` is the cron default; `boost` is for a manual full run. These are local safety
caps, not vendor quotas. CI sets `PIPELINE_DAILY_CALL_LIMIT=2000` so the operator ceiling
cannot bind before the per-key rows do; do the same for a heavy local catch-up.

- `npm run check` runs typecheck, unit tests, and eval in parallel; CI runs `checks` and
  `e2e` as parallel jobs.
- Checks never write `pipeline/state.json` or `src/data`, so they are safe beside a live
  run. The wrapper gates first: a broken build should not spend API calls.
- Never run two pipeline processes against the same state file or repository.
- After a manual run, unset `PIPELINE_PROFILE` (or set `steady`) so the cron returns to
  the lean profile.

### The first heavy run

At the start of the agentic rollout the registry holds 8 known sources with a `programId`
and 81 backlog `extract` sources without one, so 89 sessions. The 43 `monitor` sources are
excluded because they have no cycle to research.

```bash
./scripts/run-pipeline-full.sh --profile boost --seed-scope all --max-seeds 89 --no-checks
```

Expect: one commit per finished scholarship, one file per published program under
`pipeline/research/`, and a `pipeline/runs/<runId>.json` that lists every session with its
verifier, key labels, commit, and error. A run that stops at the 35-minute budget leaves
the rest `paused`; the same command continues them.

Do not push until the report and the commits have been read.

### Annual source URL curation

Official program pages move with each intake (for example a `.../2026` news
page). Before an intake opens:

1. Open the provider's scholarship index and find the current program page.
2. Update `pageUrls` for that source in `pipeline/sources.json`. Keep
   `sourceId` and `programId` stable; they are the identity used by saved
   tracker entries.
3. Keep the old cycle in the program JSON. Add the new cycle; never overwrite
   history.
4. Run `npm run pipeline -- --source <sourceId> --no-discovery` and confirm the
   new cycle, its source list, and its verification result.

### When the site leaves demo mode

`src/data/run-status.json` flips to `live` only on a live run that finished with zero
failures and at least one published program. A dry run never flips it. Until then the
demo banner stays. Never set `mode: "live"` by hand.

## Troubleshooting

| Symptom | Check |
| --- | --- |
| Build fails with “Invalid program file” | The message names the JSON file; fix it against `src/lib/schema.ts`. |
| Sitemap or canonical URLs use the wrong domain | Update `site` in `astro.config.mjs`, the `Sitemap:` line in `public/robots.txt`, and `ORIGIN` in `tests/unit/canonical.test.ts`. Use `https://scholarships-pk.pages.dev`, never a version or hash URL. |
| A push did not reach the site | Check the Pages project's deployment list. If nothing was built, `deployments_enabled` / `production_deployments_enabled` are off — that is the setting that silently freezes the site. |
| The site is older than `main` | Same check: a Pages build that never ran, or the latest build failed. Read its log in the dashboard. |
| “This project is disconnected from your Git account” | The Git integration for `scholarships-pk` is broken. Reconnect the repository in the Pages dashboard; until then the site does not publish. |
| The site health check fails on the canonical link | The build published a different origin. Re-check the three files in **Production origin**. |
| “Report an issue” points at `OWNER/REPO` | Update `PUBLIC_REPO_URL` in `src/lib/constants.ts`. |
| e2e fails because port 4322 is busy | Stop the stale preview; the Playwright config always builds fresh and refuses to reuse a server. |
| The site deploy fails at `wrangler deploy` | The token lacks **Workers Scripts: Edit**, or `CLOUDFLARE_ACCOUNT_ID` is missing. |
| Banner says demo data after automation is live | Confirm the robot committed `run-status.json` with `mode: "live"` and a fresh timestamp. |
| Scheduled workflow fails with “push declined” | Workflow permissions are read-only; set **Settings → Actions → General → Workflow permissions → Read and write**. |
| Workflow runs but changes nothing | No provider secrets are set, so the pipeline exits 0 by design. Add at least one key. |
| A run is stuck on `running` | Re-run the workflow; it resumes from the checkpoint. Do not delete `pipeline/state.json`. |
| Every scholarship pauses | The run budget or the operator's `PIPELINE_DAILY_CALL_LIMIT` ran out. Read `pipeline/runs/`, raise the ceiling if the vendor rows allow it, and run again. |
| A scholarship is re-researched although nothing changed | A key page now returns an error (`recheck-failed`), or its deadline is inside `PIPELINE_RECHECK_NEAR_DAYS`. Both are deliberate. |
| The verifier reports `same-provider-key` | Add a Gemini key from a different project, or Cloudflare / OpenRouter, so research and verification do not share one key. |
| A run publishes nothing and warns `no-verifier` | No independent verifier is configured. Add a Cloudflare, OpenRouter, or second-project Gemini key. |
| The same page is checked every day | Its content hash changed, or the source changed. Read `pipeline/runs/` for the reason. |
| A monitor source reports “Review needed” | The official page changed. Confirm the new cycle by hand, update the program JSON, then re-run. If the page keeps changing (news banners, cookie notices), move the source to `extract` once its cycle structure is stable. |
