# Deployment and operations runbook

This is a static site. There is no server, database, or runtime secret in the public
app: Cloudflare Pages serves the files produced by `npm run build` from `dist/`.

- **Hosting:** Cloudflare Pages, free plan
- **Source:** GitHub repository, production branch `main`
- **Build:** `npm run build`
- **Output:** `dist`
- **Node:** 24 (the version pinned in CI)
- **Data:** `src/data/programs/*.json`, validated by `src/lib/schema.ts` on every build
- **Data status:** `src/data/run-status.json` (`sample` or `live` + last successful run)

## One-time Cloudflare Pages setup (owner)

1. Push the repository to GitHub.
2. Open the Cloudflare dashboard → **Workers & Pages** → **Create** →
   **Pages** → **Connect to Git**, then authorise GitHub and select this repository.
3. Use these build settings:
   - **Production branch:** `main`
   - **Framework preset:** Astro (or None)
   - **Build command:** `npm run build`
   - **Build output directory:** `dist`
   - **Environment variable:** `NODE_VERSION=24`
4. Save and deploy. **Expected:** the first production deployment succeeds and the
   build log ends with the page count and `sitemap-index.xml created`.
5. Open the `*.pages.dev` URL. **Expected:**
   - `/` returns 200 and shows the demo-data banner
   - a listing page, `/archive/`, `/about/`, and `/my-applications/` return 200
   - `/sitemap-index.xml` and `/robots.txt` return 200
   - the browser console has no errors
6. Optional custom domain: add it in **Custom domains**. Then replace the
   placeholder origin before the next deploy (see “Placeholders to replace”).

### Production origin

The production URL is:

```text
https://scholarships-pk.pages.dev
```

| File | Value |
| --- | --- |
| `astro.config.mjs` | `site: 'https://scholarships-pk.pages.dev'` |
| `public/robots.txt` | `Sitemap: https://scholarships-pk.pages.dev/sitemap-index.xml` |

Both must use the stable production alias. Never use a per-deployment hash URL
(such as `e4930463.scholarships-pk.pages.dev`): the hash changes on every
deploy, so canonical links and the sitemap would point at an old frozen build.
The sitemap and canonical URLs depend on this value. The report-issue links
point at the project repository. Keep that repository public before launch, or
the links will return 404 for visitors who are not signed in to GitHub.

The previous project, `scholarship-tracker` (hostname
`scholarship-tracker-6wv.pages.dev`), still exists and builds from the same
repository. It is a temporary backup. Delete it in **Workers & Pages** when the
new project has been stable for a few days, so each push stops triggering two
builds.

### Reconnect Git when Cloudflare says the project is disconnected

If the Pages project shows **“This project is disconnected from your Git
account. This may cause deployments to fail.”**, pushes to `main` will not
deploy. Cloudflare's documented fix is to check repository access first, then
reinstall the GitHub app if access is already granted.

The GitHub app is named **Cloudflare Workers and Pages**. It is shared by
Workers and Pages projects. Uninstalling it affects every project connected to
that GitHub account, so do that only if the access check does not fix it.

1. Open the Cloudflare dashboard → **Workers & Pages** → the project.
2. Go to **Settings** → **Builds** → **Git Repository** → **Manage**.
3. On GitHub, open the **Cloudflare Workers and Pages** app settings.
   Under **Repository access**, confirm that **Only select repositories**
   includes `abduljawad-ai/scholarship-tracker`. If it is missing, add it and
   save. Then retry a deployment.
4. If access is already granted, reinstall the app:
   - In the GitHub app settings, choose **Uninstall "Cloudflare Workers and
     Pages"** → **Uninstall**.
   - Return to Cloudflare → **Workers & Pages** → **Create application** →
     **Pages** → **Connect to Git**.
   - Choose **+ Add account**, select the GitHub account, then **Install &
     Authorize**. Grant access to `scholarship-tracker`.
5. Return to the existing project (do not create a duplicate) and use
   **Retry deployment** on the latest production build, or push an empty commit
   to `main`.
6. **Expected:** the warning disappears and a new production deployment builds
   from the latest `main` commit with branch `main`, command `npm run build`,
   output `dist`, and `NODE_VERSION=24`.

## Preview and production behaviour

- Every push to `main` creates a **production** deployment.
- Every other branch and every pull request creates a **preview** deployment with
  its own URL. Preview deployments are safe to share for review; they are not
  indexed unless linked.
- Cloudflare rebuilds automatically. There is no manual publish step.
- GitHub Actions runs the same checks on every push and PR: typecheck, unit tests,
  production build, and Playwright end-to-end tests.

## Rollback

1. Cloudflare dashboard → **Workers & Pages** → this project → **Deployments**.
2. Select the last known-good **production** deployment.
3. Choose **Rollback to this deployment** (Cloudflare may label it **Promote to
   production**).
4. **Expected:** the production alias switches to the older build immediately; no
   rebuild is needed.
5. Verify `/`, one listing page, `/archive/`, and `/sitemap-index.xml`.
6. Fix forward on `main`; do not delete deployments, because they are the rollback
   history.

If a bad **data** change was published, revert the commit that changed
`src/data/programs/` and push. Cloudflare rebuilds from the corrected data. Do not
hand-edit generated files in `dist/`.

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
- Cloudflare deployment: **live** at `https://scholarships-pk.pages.dev`

### First live run recorded on 2026-11-28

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

What the live data still cannot show, and why:

- No deadline renders as a date. Groq alone reads them, so they stay
  `provisional` and the UI says "Not confirmed". A second provider
  (`GEMINI_API_KEY` or `OPENROUTER_API_KEY` + `OPENROUTER_MODEL`) is required
  before a deadline can be `verified`.
- No Apply button anywhere, because no cycle has a verified apply URL.
- Funding and eligibility stay behind the "not confirmed" panel until Plan 3
  curation adds an official quote per program.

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

The robot runs on GitHub Actions, not on a laptop. It reads official pages,
extracts cycles and guides, verifies them with a second model, and commits the
result to `src/data/` and `pipeline/`. Git history is the audit log.

- **Workflow:** `.github/workflows/pipeline.yml`
- **Schedule:** `0 2 * * *` UTC, which is 07:00 in Pakistan
- **Manual run:** GitHub → **Actions** → **Data pipeline** → **Run workflow**
- **Job timeout:** 45 minutes; the loop runs up to 10 segments of 20 items
- **Reports:** `pipeline/runs/` (uploaded as the `pipeline-reports` artifact)

A manual dispatch always checks out `main`, so a feature branch can never
publish data.

### One-time setup (owner)

1. Add the provider secrets you have: **Settings → Secrets and variables →
   Actions → New repository secret**. Every secret below is optional; a missing
   one is skipped, not fatal.

   | Secret | Form | Where to get it |
   | --- | --- | --- |
   | `GEMINI_API_KEY` | single key, or `GEMINI_API_KEYS` as a list, or `GEMINI_API_KEY_1..20` | Google AI Studio → API keys |
   | `GROQ_API_KEY` | single key, or `GROQ_API_KEYS`, or `GROQ_API_KEY_1..20` | Groq console → API keys |
   | `BRAVE_API_KEY` | one key only | Brave Search API dashboard (card required for the free credit; about 1,000 queries per month) |
   | `EXA_API_KEYS` | comma/semicolon/newline list, or `EXA_API_KEY_1..10`, or `EXA_API_KEY` | Exa dashboard → API keys (one key per consenting account) |
   | `TAVILY_API_KEY` | one key only | Tavily dashboard → API keys (about 1,000 credits per month) |
   | `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_MODEL` | all three or none | Cloudflare dashboard → Workers AI |
   | `OPENROUTER_API_KEY`, `OPENROUTER_MODEL` | both or none | OpenRouter dashboard → Keys |

   The pool parser drops duplicates, so setting the same key in both the list
   and the numbered form is safe. `BRAVE_API_KEY` and `TAVILY_API_KEY` are
   deliberately single-account: their terms forbid sharing or rotating keys
   across accounts (see `docs/research/2026-11-29-free-search-and-social-apis.md`).
   With no AI secrets the run exits 0 and changes nothing; with no search keys
   the search pass is skipped and the registry still runs.
2. Set **Settings → Actions → General → Workflow permissions → Read and write**.
   The workflow requests `contents: write`; a repository or organization policy
   that caps workflow permissions at read-only will still block the data commit.
3. Run the workflow once by hand and confirm it commits. Only then is the site
   allowed to leave demo mode.

### Provider routing

`extract` and `discover` use Groq then Gemini. `extract-long` and `verify` use
Gemini then Cloudflare Workers AI. Groq is never a verifier, and the verifier
excludes every provider that touched the extraction. With only Groq configured,
no fact can be verified and the run says so in `### Warnings`. The ranked
free-tier research behind this order is in
`docs/research/2026-11-28-free-ai-provider-limits.md`.

### Images and scanned PDFs (vision)

Some official announcements exist only as a poster, a screenshot, or a scanned
PDF with no text layer. When a fetched page is a raster image (JPEG/PNG/WebP) or
a PDF whose text layer is empty, the robot reads it with a **vision model**
(Gemini, then Cloudflare) instead of failing the short-page guard.

The trust rule is the same, with one documented difference: an image has no
source text to quote against, so an evidence `quote` is the model's
**transcription** of what the image shows. A transcribed fact is published only
when it is plausible (real calendar date, HTTPS apply link) **and** a second
vision model reads the same value from the same image. Anything else is dropped,
never guessed. The `extract-image` and `verify-image` tasks are routed like the
other vision-capable work and honour the same key pools and cooldowns.

GitHub emails the repository owner when a scheduled workflow fails, so no extra
alert service is needed.

### Source modes

Every entry in `pipeline/sources.json` has a `mode`:

| Mode | Use it for | What the robot does |
| --- | --- | --- |
| `extract` | A page with a machine-readable cycle (dates, apply link, guide) | Reads the page, verifies the facts with a second model, and publishes to `src/data/programs/` |
| `monitor` | An official page with no reliable cycle structure | Fetches and hashes the page only. A change adds a **review needed** item; nothing is published |

Use `monitor` rather than guessing a cycle from prose. A monitor source keeps its
last curated cycle in `src/data/` and never invents a deadline.

A monitor source pointed at a bare portal root (for example
`https://www.uok.edu.pk/`) is usually a login or landing page. Discovery can only
read that host's `sitemap.xml`, not the public notice behind the portal. Prefer a
public notices/announcement URL in `indexUrls`, and read the run report: it warns
once per bare-root monitor source so the blind spot is visible rather than silent.
Discovery scoring already prefers a public notice page over a bare root.

### Evidence gates the listing

The listing publishes a funding or eligibility section only when the cycle has a
`funding.*` or `eligibility.*` evidence quote. Without one it shows a neutral
"not confirmed" panel and links to the official page. Cards show
"Funding unconfirmed" instead of a funding label.

The robot does not extract program-level funding or eligibility, so those
sections stay hidden until a human adds a quote (Plan 3 curation). This is
intentional: the site must never publish an unsourced fact. A curated entry
survives later runs because `mergeEvidence` preserves fields the extraction does
not produce.

### Rejected extractions get one repair

A model answer that fails the trust checks is never published. Instead, the
pipeline sends it back once with the exact validation errors, the original page
text, and the previous answer. The repaired answer must pass the same schema and
quote checks. A second failure marks the item failed; there is no third attempt.

This handles shape drift (an extra top-level key) and paraphrased quotes (for
example an ellipsis in place of a list) without weakening either gate. The page
text is resent because the model must copy quotes character for character.

Verification excludes every provider that touched the extraction, including the
repairer. If the repair used the only other provider, the fact stays provisional
rather than letting an extractor verify its own work.

When a page has a deadline or apply link but no independent provider can verify
it, the run report adds a `warnings` entry and the job summary prints
`### Warnings`. A verifier that is configured but fails is reported with its
actual reason, for example:

```text
- sindh-matric-scholarship: The second provider failed: API key not valid.
```

The run still publishes, because a provisional fact is allowed; the warning
exists so a successful-looking run does not hide the missing or broken
verifier.

An HTTP 403 is reported as a possible cloud-IP block. The source backs off and
retries; five consecutive source failures retire it. Before resetting a retired
source, confirm the page is reachable from a normal network, then clear its
health entry in `pipeline/state.json`.

### Review queue

Monitor sources and suspicious changes are not published. They appear in the run
report (`pipeline/runs/<runId>.json` under `review`, and the `### Review needed`
section of `pipeline/runs/<runId>.md`). To clear an item:

1. Open the official page and confirm what changed.
2. Update the program JSON and `lastVerified` date by hand, or change the source
   to `extract` once the page has a stable cycle structure.
3. Re-run the pipeline. The new hash is recorded, so the item does not repeat.

Review items are a signal, not an error: a clean run can still need review.

### State values

`pipeline/state.json` is the checkpoint. `state.run.status` is one of:

| Value | Meaning |
| --- | --- |
| `running` | A run is in progress; the next segment resumes it |
| `paused` | Stopped on purpose (for example a provider outage); resume by hand |
| `complete` | Finished; the next run starts fresh |
| `failed` | No item could be checked; the next run starts fresh |

Per-item checkpoints live in `state.pages` and `state.sources`. A page whose
content hash is unchanged is skipped, so a quiet day costs almost nothing.

### Resume after a pause

A paused run keeps its item checkpoints. Clear the pause by running the
workflow again; it picks up where it stopped. Do not delete
`pipeline/state.json` to "fix" a pause — that re-fetches and re-spends model
calls.

A short rate limit is not a pause. The router reads `Retry-After` or the
provider's "try again in 9s" message, waits it out (up to 30 seconds, twice),
and retries the same model. A provider is cooled down only when the wait is
longer than that or the retries fail. Monitor sources are checked before
extract sources, so a provider outage never blocks the free hash checks.

### Roll back a bad data commit

1. Find the commit that changed `src/data/programs/`.
2. `git revert <sha>` and push to `main`.
3. Cloudflare rebuilds from the corrected data.

Never hand-edit files in `src/data/`; the robot owns them.

### Discovery and auto-publish

New scholarships are discovered from the registry, sitemaps, feeds, and a
bounded web search, then routed automatically. There is no human approval step;
the trust rules decide the destination.

| Destination | When | Where it goes |
| --- | --- | --- |
| Program | Official host, every core fact has a quote, a second provider confirms it, score ≥ 80 | `src/data/programs/`, published |
| Provisional program | Official host, score 60–79, or one detail unconfirmed | `src/data/programs/`, published as provisional |
| Lead | Reputable third party or publication, score 35–59 | `src/data/leads/`, the Unconfirmed shelf |
| Rejected | Aggregator, unknown or social host, or score < 35 | `pipeline/candidates.json` audit trail only |

A provisional program may have an empty `fundedLevels`, `applicantStages`, or
`funding.type: "unknown"`. The UI renders those as “Not confirmed”; the pipeline
never invents the missing value.

`pipeline/candidates.json` is now an audit trail, not a review gate. It records
what was seen, where it was routed, and why. Keep it in the data commit.
Pending entries are never pruned (the merge cap bounds them); published, lead,
and rejected entries age out after 90 days so the file stays readable.

A lead that is later confirmed on the same official URL is marked `promoted`
with a `promotedTo` program id. It stays on disk for audit but leaves the
Unconfirmed shelf, so one scholarship is never listed twice.

#### Search discovery

Search is a discovery surface, never a fact source. Official hosts are fetched
and classified; aggregators are followed to the official page they link to but
are never quoted; recognised bodies and publications become pointer leads with
no deadline and no Apply button.

Budgets live in `scripts/pipeline/config.ts` and are deliberately small:

- 12 queries per run, 10 results per query, 20 page fetches per run
- 900 Brave calls, 300 Exa calls, 300 Tavily calls per month
- A 20-hour minimum interval between successful search passes, so the
  ten-segment workflow cannot spend a month of credit in one day
- A 2-hour backoff after a pass that ended with errors, so one bad provider
  neither silences search for a day nor burns the month's credit

The state records `lastSearchAt` (last clean pass) and `lastSearchAttemptAt`
(last attempt, clean or not). Only a clean pass earns the 20-hour interval.

A manual run can bypass the interval with `--force-search`. Use it sparingly.

Leads live in `src/data/leads/`, are `noindex`, and are excluded from the
sitemap, site search, archive, and tracker. They carry a title, provider,
country, where they were found, and the trust breakdown. They never carry a
deadline, an Apply button, or a verified claim.

To run maintenance without discovery or search:

```bash
npm run pipeline -- --no-discovery
```

Routing still runs: pending candidates from an earlier run are drained even
when discovery is switched off. Only the discovery and search surfaces are
skipped.

### Trust score

Every routed item gets a deterministic score from 0 to 100, stored with its
factors. The factors are source authority (30), evidence quality (20),
independent verification (20), corroboration (10), freshness (5), completeness
(5), and source history (10), with penalties for conflicts and scam signals.
Gates cap the band; a high score never lifts a fact above its evidence.

The listing card and detail page show the stamp and, on the detail page, the
factor breakdown. Keep the explanation visible: the score exists to be checked,
not to be taken on faith.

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
repository secret, then run one search-enabled segment to confirm. Brave and
Tavily are single-account; Exa is one key per consenting account. Exa's limits
are account-wide ($10/month credits, 10 QPS team-wide), Tavily's free plan is
1,000 credits/month, and Brave publishes no free query count. Do not create
accounts to add quota; `DEFAULT_SEARCH_BUDGETS` holds local safety caps, not
vendor quotas.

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
`EXA_API_KEY_1..4`, `TAVILY_API_KEY`. Add Cloudflare before relying on
verification.

### Run the full pipeline manually

Preflight:

```bash
npm run check
npm run keys -- status
```

Dry run (writes nothing, spends a small number of calls):

```bash
./scripts/run-pipeline-full.sh --dry-run --no-checks --max-items 2
```

Live full run:

```bash
./scripts/run-pipeline-full.sh --profile boost
```

Review `pipeline/runs/<runId>.json`, `pipeline/state.json`, and
`git diff src/data`. The report must show `remaining: 0`. If it does not, rerun
the same command; the state resumes at the pages left behind.

Commit only a complete, failure-free run:

```bash
git add src/data pipeline && git commit -m "data: manual full refresh 2026-12-01"
```

`src/data/run-status.json` flips only through `setRunStatusLive`; never edit it.

Rollback: `git revert <sha>`. If one key is the cause,
`npm run keys -- reset <label>`.

### Profiles, parallel checks, and steady state

| Budget | steady | boost |
| --- | --- | --- |
| Local AI calls | 180 | 300 |
| Discovery | 3 rounds, 18 queries, 40 fetches, 10 candidates | 5 rounds, 30 queries, 60 fetches, 16 candidates |
| Search | 12 queries, 20 fetches | 20 queries, 30 fetches |

`steady` is the cron default; `boost` is for a manual full run. These are local
safety caps, not vendor quotas.

- `npm run check` runs typecheck, unit tests, and eval in parallel; CI runs
  `checks` and `e2e` as parallel jobs.
- Checks never write `pipeline/state.json` or `src/data`, so they are safe to run
  beside a live pipeline. The full-run wrapper still gates first: a broken build
  should not spend API calls. The pipeline itself is one writer; its speed comes
  from batched verification, the evidence excerpt, and the profile budgets, not
  from running two pipeline processes.
- The scheduled workflow checks 20 pages per segment and continues while the
  newest run report shows `remaining` above zero, up to 10 segments. A paused
  run stops the loop and resumes next time.
- Body blocks survive only when their `quote` is on the page; a block without
  one is dropped before publish, so a body fact is always something the official
  page actually says.
- Never run two pipeline processes against the same state file.
- After the manual run, leave `PIPELINE_PROFILE` unset (or `steady`) so the cron
  returns to the lean profile.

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
   new cycle, its evidence, and its verification labels.

### When the site leaves demo mode

`src/data/run-status.json` flips to `live` only when a real run checked at
least one item, had zero failures, zero unhealthy sources, and was not a dry
run. Until then the banner stays. Never set `mode: "live"` by hand.

## Troubleshooting

| Symptom | Check |
| --- | --- |
| Build fails with “Invalid program file” | The message names the JSON file; fix it against `src/lib/schema.ts`. |
| Sitemap or canonical URLs use the wrong domain | Update `site` in `astro.config.mjs` and the `Sitemap:` line in `public/robots.txt`. Use the stable `scholarships-pk.pages.dev` alias, never a deployment hash URL. |
| “This project is disconnected from your Git account” | Reconnect GitHub in **Settings → Builds & deployments → Git repository**; see “Reconnect Git” above. |
| “Report an issue” points at `OWNER/REPO` | Update `PUBLIC_REPO_URL` in `src/lib/constants.ts`. |
| e2e fails because port 4322 is busy | Stop the stale preview; the Playwright config always builds fresh and refuses to reuse a server. |
| Cloudflare build uses the wrong Node version | Set `NODE_VERSION=24` in the Pages environment variables. |
| Banner says demo data after automation is live | Confirm the robot committed `run-status.json` with `mode: "live"` and a fresh timestamp. |
| Scheduled workflow fails with “push declined” | Workflow permissions are read-only; set **Settings → Actions → General → Workflow permissions → Read and write**. |
| Workflow runs but changes nothing | No provider secrets are set, so the pipeline exits 0 by design. Add at least one key. |
| A run is stuck on `running` | Re-run the workflow; it resumes from the checkpoint. Do not delete `pipeline/state.json`. |
| The same page is checked every day | Its content hash changed, or extraction failed validation. Read `pipeline/runs/` for the reason. |
| A monitor source reports “Review needed” | The official page changed. Confirm the new cycle by hand, update the program JSON, then re-run. If the page keeps changing (news banners, cookie notices), move the source to `extract` once its cycle structure is stable. |
