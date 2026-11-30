# Agentic, parallel research pipeline — design

Date: 2026-12-01
Status: **draft** — awaiting approval
Supersedes: the trust-score and batch-verification parts of
`2026-11-29-discovery-trust-autopublish-design.md`
Owner: primary agent

## 1. Intent and why

The current pipeline makes a deterministic trust score decide whether a fact is
real. That puts a rigid gate in front of a reasoning problem: a page can be
official, current, and clearly written, and still score 71 and be held back as
provisional. In practice the gate costs calls and then throws the finding away.

The operator wants the opposite shape:

- If a fact comes from an official source — a government, education, or
  institute site, the official registry, or a page clearly linked from one — it
  is accepted as real. No score, no per-field `verified`/`provisional` label.
- Each scholarship gets its own reasoning agent session. The agent reads pages,
  decides what to search or fetch next, compacts what it has learned, and
  returns structured JSON. It is a harness loop, not a single summarise call.
- Each scholarship is verified on its own by a reasoning model, after that
  scholarship is researched. Verification is never one giant batch.
- Many scholarships run at the same time. Each session leases its own API key
  and keeps it. A failed key is cooled and the session leases the next one.
- A scheduler knows each model and provider's RPM/RPD/TPM/TPD and will not hand
  out a key that has no capacity.
- Every completed scholarship is committed on its own, not only in one nightly
  commit.
- The public page shows one compact "Where this comes from" list per
  scholarship. There are no per-fact URLs, quotes, or scores in the UI.

The result should be a smaller, more honest pipeline: official provenance on
the way in, one reasoning pass per scholarship, one independent check per
scholarship, and a source list the student can open.

## 2. Goals

1. Remove the trust score, trust band, per-field verification states, and the
   evidence-quote publish gate.
2. Replace single-shot extraction with a bounded, resumable agent loop per
   scholarship.
3. Verify each scholarship separately with a reasoning model, after research.
4. Run scholarships in parallel with a global rate-limit scheduler and
   exclusive key leases.
5. Commit each completed scholarship; push each commit in CI.
6. Publish one page-level source list per scholarship and remove per-fact
   source URLs from the data model and the UI.
7. Keep the existing fetch, PDF, robots, sitemap/index, search-provider, key
   health, failure classification, state pruning, report, CI, and wrapper code
   wherever it still fits.
8. Keep the site fast, static, and usable without JavaScript.

## 3. Non-goals

- No human approval step before publish. Verification is automated.
- No new AI or search vendor. Gemini, Groq, Cloudflare, OpenRouter, Exa, Brave,
  and Tavily are the pool.
- No social platforms as fact sources.
- No bypass of robots.txt, paywalls, login walls, or rate limits.
- No accounts or extra organizations to multiply quota.
- No UI redesign beyond removing the trust UI and adding the sources
  disclosure. The Civic Scholar palette and type stay.

## 4. Anti-goals

These make the project a failure even if it technically runs:

- Publishing a fact that no allowed page supports.
- Letting a search snippet or an aggregator become a deadline.
- An unverified agent guess rendered as a date or an Apply button.
- Parallel sessions silently sharing one key and burning a quota in minutes.
- One failed scholarship aborting the whole run.
- A run that commits half a JSON file, or commits a program the verifier
  rejected.
- Bringing back a single opaque number that a student is asked to trust.

## 5. Constraints

- **Policy.** Groq limits are organization-wide, and Groq's acceptable-use
  policy forbids orchestrating usage across organizations. One organization
  only; extra keys in it survive revocation and add no throughput. Gemini
  limits are per project, not per key; keys from one project add no throughput.
  Exa limits are team-wide across keys; Brave and Tavily are single-account.
  The scheduler models these facts instead of pretending every key is a new
  quota.
- **Published limits.** Groq `openai/gpt-oss-120b`: 30 RPM, 1K RPD, 8K TPM,
  200K TPD (as served on the Free tab; the page also calls these Developer-plan
  base limits, so treat them as observed). Cloudflare Workers AI: 300 RPM text
  generation, 10,000 Neurons/day. OpenRouter free: 20 RPM, 50 RPD. Gemini
  publishes no general free-tier table; the operator reads the real values in
  AI Studio and can override the conservative defaults.
- **Time.** A GitHub Actions job is 45 minutes. The first manual run is local
  and may be longer. Sessions must checkpoint so a stopped run resumes.
- **Money.** First heavy run is expected to spend a large share of the free
  allowance; later runs must be leaner because unchanged scholarships are
  skipped.
- **Trust contract.** The demo banner stays until a real live run succeeds, and
  `src/data/run-status.json` changes only through `setRunStatusLive`.

## 6. Approaches considered

### A. In-process orchestrator with a global scheduler — chosen

One process owns the seed queue, the key pool, the scheduler, and the commit
queue. Each scholarship runs as an agent session in a worker slot. The
scheduler is the single place that knows every key's usage, so parallel
sessions cannot oversubscribe a key. Per-scholarship commits are serialized
through one queue.

Trade-off: more code in one process and a real concurrency problem to get
right. But the rate limits are shared global state, and this is the only shape
that handles them precisely.

### B. CI matrix fan-out — rejected

One Actions job per scholarship, one secret per job. Looks parallel, but jobs
cannot see each other's usage, so the scheduler becomes guesswork; every job
pays checkout and install; and concurrent pushes collide. It makes the
rate-limit problem worse, not better.

### C. Sequential agent with parallel fetches — rejected

One scholarship at a time, fetch pages concurrently. Much simpler, but it
ignores the requested throughput and makes a heavy first run take hours.

**Decision:** A. The operator picked it after seeing the trade-offs.

## 7. Architecture

```
seed builder (registry + optional discovery)
        ↓
seed queue  ──►  worker pool (N sessions)
                   │
                   ├─ research agent session (lease key)
                   │    fetch / search / compact notes / repeat
                   │    finish → ProgramDraft + internal support
                   │
                   ├─ verifier session (lease key, independent provider)
                   │    support check → ok | fixes | problems
                   │    one repair turn if needed
                   │
                   ├─ publish (source gate, merge, write JSON)
                   │
                   └─ commit queue (git add + commit, push in CI)
        ↓
report + state + run status
```

### 7.1 Stages

1. **Seed build.** Load `pipeline/sources.json` and
   `pipeline/discovered-sources.json`, plus every published program that has no
   registry source (seed = its `officialUrl`). The seed set is controlled by
   `--seed-scope`:
   - `known` — the 8 active sources with a `programId` (default for a dry run).
   - `backlog` — the 81 active `extract` sources that have an official URL but
     no `programId`.
   - `all` — known + backlog (89 sessions today). **This is the first heavy
     run's scope.** `--max-seeds N` caps it when quota is tight.
   - The 43 `monitor` sources are portal/landing pages with no machine-readable
     cycle; they stay out of the first run. A later pass can convert a monitor
     source to `extract` once a public page carries the cycle.
   - Optionally `--discover` runs the existing discovery to add candidates; a
     candidate with an official URL yields a seed with `programId: null`.
2. **Resume.** Drop seeds whose last session is `published` and whose tracked
   page hashes are unchanged and still fresh, unless `--force` is set (see
   §16.3).
3. **Research.** One agent session per seed, in a worker slot.
4. **Verify.** One verifier session per completed draft, independent of the
   research provider where possible.
5. **Publish.** Deterministic provenance gate, merge into the existing program
   (or create one), write atomically.
6. **Commit.** Queue the program file and its research record; commit; push in
   CI.
7. **Report.** Per-scholarship rows, token and key usage, warnings, resume
   state.

### 7.2 Module map

New modules:

| File | Responsibility |
| --- | --- |
| `scripts/pipeline/provenance.ts` | Host classification and the allowed-URL chain. Replaces the host part of `trust.ts`; no scoring. |
| `scripts/pipeline/limits.ts` | Published and conservative model limits; env overrides. |
| `scripts/pipeline/scheduler.ts` | Key leases, sliding windows, reservations, org/project grouping, wait/pause. |
| `scripts/pipeline/agent/session.ts` | The research harness loop, budgets, checkpoints. |
| `scripts/pipeline/agent/tools.ts` | `fetch`, `search`, and observation shaping. |
| `scripts/pipeline/agent/prompt.ts` | System/user prompts and the turn schema. |
| `scripts/pipeline/verifier.ts` | Per-scholarship verification and the repair turn. |
| `scripts/pipeline/commit.ts` | Serialized per-program git commit and optional push. |
| `scripts/pipeline/orchestrator.ts` | Seed queue, worker pool, result aggregation. |
| `scripts/pipeline/migrate-data-v2.ts` | One-time data/lead/candidate migration. |

Reused with changes:

- `fetch.ts`, `pdf.ts`, `html.ts`, `http.ts`, `text.ts`, `dates.ts`, `urls.ts`
- `extract-image.ts` (vision pre-processing for image-only and scanned-PDF
  pages; the agent still receives text)
- `search/client.ts`, `search/providers.ts`, `search/discover.ts` (seed mode)
- `discover.ts` (sitemap/index/feed seed building; classify prompt simplified)
- `key-pool.ts`, `failure.ts`, `keys.ts`, `state.ts`, `report.ts`
- `publish.ts` (merge and atomic write; no evidence/verification)
- `sources.ts`, `leads.ts`
- `main.ts`, `scripts/run-pipeline-full.sh`

Removed:

- `trust.ts`
- `verify-batch.ts`, `verify-extraction.ts`, `verify.ts` (quote-based path)
- The trust panels and verification badges in the UI.

Replaced:

- `run.ts` → thin wrapper around `orchestrator.ts` (kept as the public
  `runPipeline` entry so tests and `main.ts` do not churn).
- `route.ts` → deterministic provenance routing for seeds and leads.
- `types.ts` → new session, scheduler, and draft types.

## 8. Provenance: what counts as official

The deterministic gate runs in the orchestrator, never in the model.

- A **seed URL** is allowed when its host is in the source's `officialHosts`,
  or when the host classifies as `gov`, `edu`, or `official-provider`.
- A **fetched URL** is allowed when either:
  - its host is already allowed (registry, `gov`, `edu`, `official-provider`),
    or
  - the agent supplies `from`, `from` is allowed, and the URL appears as a link
    in the already-fetched text/HTML of `from`. A PDF is allowed by the same
    rule when its URL appears in the parent page text.
- A **search result** is a pointer. It is offered to the agent only when its
  host is allowed by the rules above. An aggregator result may be shown in the
  observation as a hint but is marked not fetchable, so the agent looks for the
  official page instead.
- An **apply URL** is accepted only when it is the seed, is on an official
  host, or is linked from an allowed page. A third-party application portal is
  fine when it is linked from the official page; that link is the provenance.
- **Source list**: every URL the agent actually read and used, deduplicated by
  normalized URL, capped at 12. The seed is always first. A URL that was never
  fetched cannot be in the list.

Host classes:

| Class | Test | Fact source |
| --- | --- | --- |
| `gov` | `.gov`, `.gov.<cc>`, `gov.<cc>` | yes |
| `edu` | `.edu`, `.edu.<cc>`, `.ac.<cc>`, `ac.<cc>` | yes |
| `official-provider` | host in the registry's `officialHosts`, or the seed host | yes |
| `linked-from-official` | allowed by the link chain | yes |
| `aggregator` | known list (scholarshipdb, scholars4dev, etc.) | no, pointer only |
| `unknown` | everything else | no, unless reached through an allowed link |

No score, no weights, no bands. The only question is "where did this come
from?", and the answer is recorded as a parent chain in
`pipeline/research/<programId>.json`.

## 9. Research agent session

### 9.1 Contract

Each turn, the model receives a small JSON object:

```json
{
  "task": "research-scholarship",
  "seed": { "title": "...", "provider": "...", "country": "...", "url": "...", "officialHosts": ["..."] },
  "program": { "programId": "...", "title": "...", "provider": "..." } ,
  "notes": "compact running notes from the previous turn",
  "lastObservation": { "url": "...", "status": 200, "text": "...", "truncated": false },
  "sources": [{ "url": "...", "title": "...", "host": "...", "parentUrl": "..." }],
  "budget": { "turnsLeft": 8, "fetchesLeft": 4, "searchesLeft": 2 },
  "allowedHosts": ["..."]
}
```

The model returns exactly one of:

```json
{
  "notes": "updated compact notes",
  "next": { "action": "fetch", "url": "https://...", "from": "https://...", "focus": "deadline" }
}
```

```json
{
  "notes": "updated compact notes",
  "next": { "action": "search", "query": "Chevening Pakistan 2027 deadline" }
}
```

```json
{
  "notes": "updated compact notes",
  "next": { "action": "finish" },
  "draft": { "...": "ProgramDraft" },
  "support": [{ "field": "cycles[0].dates.deadline", "value": "2027-01-15", "sourceUrl": "https://...", "quote": "..." }]
}
```

A malformed turn gets one repair request with the schema error. A second
malformed turn ends the session as `failed`, not as a bad publish.

### 9.2 Tools

- `fetch(url, from, focus?)` — robots-checked, cached in memory for the
  session, max body text 8,000 characters. With `focus`, the observation is a
  window around the first matching term plus the page head, so the agent can
  re-read a section without carrying the whole page.
- `search(query)` — top 5 results, filtered by provenance; each result carries
  `fetchable: true|false`. One search costs one search-provider call.
- `finish` — returns the draft and internal support.

Read-only, deterministic, and budgeted. The model cannot run arbitrary shell
commands or arbitrary URLs.

An image-only page or a scanned PDF is pre-processed by the existing
`extract-image.ts` path: a Gemini vision call turns the image into text before
the observation is built, and the agent never sees raw image bytes. This keeps
one agent contract for every page and reuses working code. It costs one vision
call (max 2 per session) and is skipped with a warning when no vision-capable
provider is available.

### 9.3 Notes compaction

Only the model's own `notes`, the source list, the budget, and the latest
observation are sent back. The transcript is not replayed. The notes are capped
at 6,000 characters; the observation at 8,000. This is the harness's context
compaction: the model decides what matters and writes it down, so a 12-turn
session stays inside a small window.

The orchestrator also keeps the fetched pages in memory for the session, so a
`fetch` of an already-read URL is free and returns the cached text.

### 9.4 Budgets

Defaults, overridable per profile:

| Budget | steady | boost |
| --- | --- | --- |
| Turns per session | 8 | 14 |
| Page fetches per session | 5 | 10 |
| Searches per session | 2 | 5 |
| Vision calls per session | 1 | 2 |
| Input tokens per session (estimated) | 60,000 | 120,000 |
| Output tokens per turn | 4,096 | 6,144 |
| Session wall clock | 8 min | 15 min |

A session stops at either `finish` or a budget; a budget stop checkpoints the
notes and returns the seed to the queue for the next run. It never publishes a
partial draft.

Searches also draw from one **global** per-run search budget, not just the
per-session allowance. Defaults: 12 queries in `steady`, 40 in `boost`
(`PIPELINE_SEARCH_QUERIES`). When the global budget is gone, the scheduler
refuses further searches and the agent is told so; it must finish with fetches.
The existing monthly caps (Brave 900, Exa 300, Tavily 300) still apply. With 89
seeds, most sessions must succeed from the seed's own links; search is a
targeted fallback, not the default way to read a page.

### 9.5 Program draft

The final `draft` is the public shape minus program identity for a new program:

```ts
interface ProgramDraft {
  title: string
  provider: string
  providerType: ProviderType
  country: string
  fundedLevels: StudyLevel[]
  applicantStages: StudyLevel[]
  fields: string[]
  eligibility: Eligibility
  funding: Funding
  guide: Guide
  cycles: Array<{
    label: string | null
    status: "open" | "upcoming" | "closed" | null
    dates: { opens: string|null; deadline: string|null; resultsDate: string|null; studyStart: string|null }
    apply: { url: string|null; portalName: string|null; fee: string|null }
  }>
  details: DetailBlock[]
  sources: Array<{ url: string; title: string | null }>
}
```

The orchestrator maps each draft cycle to a stable `cycleId` with the existing
`cycleIdFromLabel`, merges into the existing program, and keeps old cycles.
Identity fields of an existing program are never changed by a draft.

### 9.6 Internal support

Support has two levels, because structured facts and prose are different
problems.

- **Structured facts** — title, provider, country, provider type, funded
  levels, applicant stages, fields, eligibility values, funding values, every
  cycle date, and the apply URL. Each non-null value needs a `support` entry:
  field path, value, source URL, and a short quote from the page. The
  orchestrator drops a structured fact with no support before verification.
- **Prose** — the guide (`steps`, `documents`, `tips`, `timeline`) and the
  `details` blocks. A verbatim quote is not required, because a useful guide is
  a faithful summary, not a transcript. Instead the draft carries
  `sectionSources`: for each guide section and detail block, the source URLs it
  was written from. The verifier checks the prose against those pages for
  contradiction and invention; a rejected section is dropped on its own.

This is an anti-hallucination check, not a public trust label. Neither support
nor `sectionSources` reaches `src/data/`; both are stored in
`pipeline/research/<programId>.json` for audit.

## 10. Verifier

One verifier session per scholarship, never a batch.

Input: the `ProgramDraft`, the distinct source URLs, the internal support, and
the fetched excerpts. The verifier may fetch a source itself if the excerpt is
missing. It checks:

1. Each non-null draft fact is present in, or directly implied by, one of its
   cited pages.
2. Dates are plausible (not in the past for a current cycle, not absurd).
3. The apply URL is on an allowed host or linked from an allowed page.
4. A new program has a title, provider, country, at least one cycle, and at
   least one source.
5. No field contradicts another (deadline before opens, results before study
   start, etc.).

It returns:

```json
{
  "ok": true,
  "problems": [],
  "fixes": {}
}
```

or

```json
{
  "ok": false,
  "problems": [{ "field": "cycles[0].dates.deadline", "problem": "page says 2027-01-15" }],
  "fixes": { "cycles[0].dates.deadline": "2027-01-15" }
}
```

Rules:

- A fix is applied only if it passes the schema and has support; otherwise the
  field is dropped.
- **A field the verifier flags is removed even when it has support.** Support
  proves the agent saw the quote; the verifier decides whether the quote means
  what the draft claims. The verifier wins.
- If `ok` is false after fixes, one repair turn goes back to the research agent
  with the problems and the same sources. The repaired draft is verified once
  more.
- A session records `verification: "passed" | "partial" | "failed"` and a
  `passedFields` list in its checkpoint and research record. Publish only
  fields the verifier passed (a fixed field counts as passed after the second
  check). A `partial` program publishes its passed fields and says "Not listed"
  for the rest; a `failed` program publishes nothing and becomes a lead or a
  failure. If the passed subset has no cycle, no source, or no title, the seed
  becomes a lead (existing official URL, no facts) or is recorded as failed.
  There is no human queue.
- The verifier excludes the research provider when another provider is
  configured. **The first run uses a second Gemini key from a different
  project**, because no independent vendor is configured yet; the report
  records `verifier: "same-provider-key"` and the run carries a visible
  warning. Adding Cloudflare or OpenRouter later removes the warning without a
  code change.
- Verification never uses Groq when Groq did the research; Groq is not a
  verifier by policy.

## 11. Scheduler and key leases

### 11.1 Limits

`scripts/pipeline/limits.ts` holds a table keyed by provider and model:

| Provider | Model | RPM | RPD | TPM | TPD | Scope |
| --- | --- | --- | --- | --- | --- | --- |
| Groq | `openai/gpt-oss-120b` | 30 | 1,000 | 8,000 | 200,000 | organization |
| Cloudflare | configured model | 20 | 100 | — | — | account + model |
| OpenRouter | configured free model | 20 | 50 | — | — | account |
| Gemini | configured model | 10 | 250 | 250,000 | 1,000,000 | project (conservative default) |

The Gemini row is a conservative starting point, not a published fact. The
operator can set `GEMINI_RPM`, `GEMINI_RPD`, `GEMINI_TPM`, `GEMINI_TPD` from AI
Studio. `npm run keys -- limits` prints the effective table and says which rows
are defaults. Groq's row is the observed table; Cloudflare and OpenRouter are
their published caps. The scheduler also honours `retry-after` on a 429, which
is the real limit when a table is wrong.

**Provider availability.** Research prefers Gemini for its long context and
structured output, with Groq as the fallback. Verification prefers Cloudflare
or OpenRouter, then a different Gemini key. A key that reports "free tier not
enabled", a suspended project, or an invalid key is disabled by the existing
failure classifier and does not enter the pool; `npm run keys -- check --live`
must pass before the heavy run starts. The run continues on the remaining
providers and reports which ones were unavailable.

**A call larger than a group's TPM.** A reservation that alone exceeds the
group's minute token limit can never be admitted. The scheduler raises
`RequestTooLargeError`; the session first shrinks the observation and
`maxOutputTokens` to fit, then retries. If the request still does not fit, it
switches to a provider whose TPM can hold it (Gemini). If no provider can,
the seed fails with a clear message instead of waiting forever. This matters on
Groq's 8K TPM: a session must compact before it can use Groq, and a 60K-token
context is a Gemini job.

### 11.2 Leases

```ts
interface LeaseRequest {
  task: AiTask
  estimatedInputTokens: number
  maxOutputTokens: number
  exclude?: string[] // failed labels, or the research provider for verify
}

interface KeyLease {
  providerId: ProviderId
  label: string
  model: string
  group: string
  release(result: { failed: boolean; failure?: FailureClassification; usage?: TokenUsage }): void
}

scheduler.lease(request): Promise<KeyLease>
```

- A lease is exclusive: while a session holds it, no other session gets that
  key.
- A lease reserves `estimatedInputTokens + maxOutputTokens` in the key group's
  minute and day windows. Reservation is what keeps parallel sessions from
  overshooting a TPM.
- On success, `release` records actual usage and returns the unused
  reservation.
- On failure, `release` records the failure, cools or disables the key, and the
  session asks for another lease with the failed label excluded.
- If no key has capacity, the scheduler waits for the earliest window reset. If
  the wait exceeds `PIPELINE_LEASE_WAIT_MS` (default 5 min), it throws
  `NoCapacityError`; the session checkpoints and re-queues. The run pauses only
  when no session can make progress and the queue is non-empty.

### 11.3 Groups

- **Groq:** all keys in one organization share a bucket. The group is
  `groq:<orgId>` when a 429 or a stored `orgId` identifies it, otherwise
  `groq:default`. Extra keys do not add throughput.
- **Gemini:** limits are per project. A key is its own group by default. If the
  operator sets `GEMINI_PROJECT_<n>=my-project`, keys with the same value share
  a group. Keys from one project never get treated as independent.
- **Cloudflare / OpenRouter:** one account group each.
- **Search:** `SearchScheduler` leases a search key for one query and enforces
  Exa's team-wide QPS, Brave's 1 rps, Tavily's 100 rpm, and the existing
  monthly credit caps. Multiple Exa keys do not add QPS or credits; they are
  revocation resilience.

### 11.4 Token accounting

`Provider.complete` changes from `Promise<string>` to:

```ts
interface ProviderResult {
  text: string
  usage?: { inputTokens: number; outputTokens: number }
}
```

- Gemini: `usageMetadata.promptTokenCount` / `candidatesTokenCount`.
- Groq: `usage.prompt_tokens` / `completion_tokens`.
- OpenRouter: `usage`.
- Cloudflare: estimate from the request and response lengths.

Before the call, reserve `ceil((system + user + observation) / 4) +
maxOutputTokens`. After the call, reconcile with actual usage. Persist
`tokensByDay` per key and per group in `pipeline/state.json`; minute windows
live in memory and reset with the process. `callsByDay` already exists and is
reused.

### 11.5 Failure handling

`failure.ts` already classifies quota, auth-transient, auth-permanent, request,
and network failures. Reuse it:

| Failure | Effect |
| --- | --- |
| quota (429) | Cool the key and its group for `retry-after` or 15 min; lease another key. |
| auth-transient (401/403) | Cool the key for 24 h; lease another key. |
| auth-permanent | Disable the key until its secret changes; lease another. |
| request (400) | Do not cool the key; repair the prompt once; then fail the turn. |
| network | Retry the same key with capped exponential backoff; then lease another. |

A permanent failure never aborts the run; it removes one key from the pool.

## 12. Parallel orchestration

- `PIPELINE_CONCURRENCY` default 4, capped by the number of configured keys.
  The heavy first run may use 6 when enough keys exist.
- A fixed worker pool pulls seeds from a queue. Each worker owns one research
  session at a time; verification runs inside the same worker after research,
  with its own lease, so key accounting stays in one process.
- **One in-flight session per `programId`.** A seed with a known `programId`
  takes a lock before it starts. A seed with `programId: null` is matched to an
  existing program by normalized `officialUrl` (host + path), then by
  normalized title + provider + country. A match takes the same lock; no match
  creates a new slug from the title. Two seeds never research the same
  scholarship concurrently.
- **Publish is serialized**, separately from research, through one queue: read
  the latest program file, merge, write atomically. This is what prevents a
  lost update when two sessions finish at once. The commit queue runs after
  publish and is serialized too.
- A session that pauses (no capacity, run budget, transient failure) is pushed
  to a retry queue with its checkpoint. It is retried once in the same run if
  capacity returns; otherwise it stays pending for the next run.
- The run ends when the queue and retry queue are empty or
  `PIPELINE_RUN_BUDGET_MS` is reached. Every unfinished session is checkpointed.
- One process only. The wrapper and CI must never start two orchestrators
  against the same state file.

## 13. Publishing and sources UI

### 13.1 Publish

- Deterministic source gate first: drop every draft source and support entry
  that is not allowed by §8.
- Drop every structured fact without support.
- Keep only fields in the verifier's `passedFields` (a fixed field counts after
  the second check). A `partial` program publishes its passed fields; a
  `failed` program does not publish.
- Merge into the existing program with the existing `mergeExtraction` logic,
  minus verification and evidence. Existing identity fields (`programId`,
  `title`, `provider`, `country`, `officialUrl`) are never changed by a draft
  for an existing program.
- Add the distinct source URLs to `program.sources`, keep old sources, refresh
  `lastVerified` for URLs read this run, cap at 12. A source with no title
  shows its domain.
- Write atomically via `writeProgramFile`, under the publish lock.
- Write `pipeline/research/<programId>.json` with the notes, source parent
  chain, support, `sectionSources`, verifier result, `passedFields`, and token
  usage. This is the audit trail and is not served to the site.

### 13.2 Data model

`Program` gains:

```ts
sources: Array<{ url: string; title: string | null; lastVerified: string }> // min 1
```

`Cycle` loses `verification`, `sources`, `evidence`, and `confidence`. The
public schema keeps `status`, `dates`, `apply`, `label`, `cycleId`.

`DetailBlock` loses `quote` and `sourceUrl`.

`Lead` loses `trust` and `evidence`. It keeps `leadId`, `title`, `provider`,
`country`, `sourceUrl`, `foundVia`, `firstSeenAt`, `lastChecked`, `status`,
`rejectionReason`, `promotedTo`.

`Program` loses `trust`. `Cycle.evidence` moves to the internal research record.

### 13.3 UI

- Listing page: replace the trust panel and the verification badges with one
  `<details class="sources-panel">`:
  - `<summary>Where this comes from (N)</summary>`
  - one row per source: title (or domain), domain, external-link icon
  - each row is at least 44×44 px, opens in a new tab, has a visible focus ring
  - the full URL is the link target and is available to assistive tech; it is
    not printed as raw text
  - the panel works with JavaScript off
- The header keeps the status pill (Open/Upcoming/Closed) and the deadline
  pill. A present deadline renders as a date. A missing deadline renders "Not
  listed". There is no "Not confirmed" state.
- `ApplyBar` shows Apply only when the cycle is open/upcoming and
  `apply.url !== null`. The reason line explains a missing or closed state.
- `StatusPanel` keeps the deadline, the official link, the tracker, and the
  source count. The verification-badge row is removed.
- `ListingCard`: remove the trust badge and the trust score. Show
  "Sources N · Checked <date>" when available. The card still shows the status
  and deadline.
- `CompactFilters`: remove the Trust select. Keep level, country, funding,
  deadline, status (five choices).
- `about.astro`: replace the quote proof with an explanation of the source
  list and a live example from a program's `sources`.
- `leads/index.astro`: remove the trust score and factors; show the pointer,
  source link, and "Unconfirmed pointer".
- Keep the demo banner, skip link, focus rings, and scrollbar styling.

### 13.4 Run status

`setRunStatusLive` is called when a live run publishes at least one program
whose verifier outcome is `passed`, the verifier ran on every published
program, and the run is not `failed`. A run whose only publishes are `partial`
does not flip the status. The demo banner then leaves. A run that publishes
nothing keeps the banner. `run-status.json` is never hand-edited.

The file is currently `live` from the old engine. The migration keeps it `live`
only because the dates that survive are official-host facts (§19); if the
migration leaves a program with a date that is not official, that date is
nulled before the migration writes. Do not reset it to `sample` as part of the
engine swap unless the operator asks for the banner during the transition.

## 14. Per-scholarship commits

```ts
commitProgram(program, options): Promise<{ sha: string | null; error: string | null }>
```

- Serialized by one queue; two sessions never run `git` at once.
- Each per-scholarship commit contains:
  `src/data/programs/<id>.json`, `pipeline/research/<id>.json`, and (in CI)
  `pipeline/state.json`. The state file is what makes the next run resume and
  skip unchanged work; leaving it uncommitted would make every CI run start
  stale and re-spend quota.
  `git commit -m "data(<id>): refresh <title>"`.
- At the end of a run, one `data: run <id>` commit adds
  `pipeline/runs/<runId>.json` and the final `pipeline/state.json`. A local run
  also commits the final state here.
- Local manual runs commit and leave the push to the operator. CI sets
  `PIPELINE_PUSH=1`: after each commit, `git pull --rebase --autostash origin
  <branch>` then `git push origin HEAD:<branch>`, with three retries and
  backoff. `--autostash` covers the state file being written by another
  session between `git add` and `pull`. If push keeps failing, stop pushing,
  keep committing locally, and report the error as a hard warning.
- A dry run never commits. `--no-commit` disables commits for a live run.
- The existing workflow's end-of-run `git add ... && git commit` block is
  removed; the process owns the commit.

## 15. Configuration

New `.env` keys (all optional):

```dotenv
PIPELINE_ENGINE=agent            # default; no legacy engine
PIPELINE_CONCURRENCY=4
PIPELINE_LEASE_WAIT_MS=300000
PIPELINE_RUN_BUDGET_MS=0         # 0 = no limit locally; CI sets 2_400_000
PIPELINE_COMMIT=1
PIPELINE_PUSH=0                  # CI sets 1
PIPELINE_AGENT_TURNS=8
PIPELINE_AGENT_FETCHES=5
PIPELINE_AGENT_SEARCHES=2
PIPELINE_AGENT_IMAGES=2
PIPELINE_AGENT_INPUT_TOKENS=60000
PIPELINE_AGENT_OUTPUT_TOKENS=4096

PIPELINE_SEED_SCOPE=known        # known | backlog | all
PIPELINE_MAX_SEEDS=0             # 0 = no cap
PIPELINE_RECHECK_DAYS=7          # open/upcoming; closed uses 30
PIPELINE_RECHECK_NEAR_DAYS=30    # within this window, re-check every run
PIPELINE_SEARCH_QUERIES=12       # global per-run cap; boost raises to 40

GEMINI_RPM=10
GEMINI_RPD=250
GEMINI_TPM=250000
GEMINI_TPD=1000000
GEMINI_PROJECT_1=project-a       # optional: group keys from one project
GEMINI_PROJECT_2=project-b
GROQ_ORG_GROUP=one-org           # optional; default is one group
```

Profiles `steady` and `boost` keep their meaning for budgets. `boost` raises
agent turns/fetches/searches and the concurrency default, never a vendor limit.

## 16. State, reports, and resume

`pipeline/state.json` additions:

```ts
interface SessionCheckpoint {
  seedId: string
  programId: string | null
  status: "pending" | "researching" | "verifying" | "published" | "failed" | "paused"
  verification: "passed" | "partial" | "failed" | null
  passedFields: string[]
  attempts: number
  notes: string | null
  sources: string[]
  /** Hash of every tracked page the session read, keyed by URL. */
  sourceHashes: Record<string, string>
  lastResearchedAt: string | null
  turns: number
  fetches: number
  searches: number
  inputTokens: number
  outputTokens: number
  lastError: string | null
  updatedAt: string
}

sessions: Record<string, SessionCheckpoint>
```

- Existing `run`, `pages`, `sources`, `providers`, `discovery`, `search` stay.
- `KeyUsage` and `ProviderUsage` gain `tokensByDay`.
- `pruneState` drops sessions older than 35 days that are `published` or
  `failed`, and keeps the current queue.
- `RunReport` gains `sessions: SessionReport[]` with per-scholarship status,
  turns, fetches, searches, tokens, keys used, verifier provider, commit sha,
  and error. The existing summary fields stay for compatibility.
- On resume, a `researching`/`verifying` session restarts from its notes and
  source list; it does not replay the transcript. Page text is re-fetched (no
  tokens) or read from the session cache if the process is still alive.

### 16.3 When a published scholarship is re-researched

"Lean later runs" must not freeze the catalogue. A published seed is skipped
only when all of these hold:

1. The key pages were re-fetched and their hashes match `sourceHashes`: the
   seed, the apply page, the deadline page, and up to one rotating supporting
   page per run (at most 4 fetches). The remaining sources rotate across runs.
2. The newest `lastResearchedAt` is within `PIPELINE_RECHECK_DAYS` (7 days for
   open/upcoming, 30 for closed/archived).
3. The cycle deadline is not within `PIPELINE_RECHECK_NEAR_DAYS` (30 days); a
   program near its deadline is re-checked every run.

Any hash change on a checked page, any stale timestamp, or a near deadline
triggers the agent again. A program with no registry source uses its
`officialUrl` as the seed. `--force` ignores all three conditions. This is the
freshness contract: an official page that moves or removes a deadline is
noticed within a week on its key pages, and daily near the deadline, without a
full research pass on every program every day.

## 17. Testing and eval

- `tests/unit/pipeline-scheduler.test.ts`: fake clock; RPM/RPD/TPM/TPD
  windows; exclusive leases; reservation and reconciliation; org/project
  grouping; no-capacity pause; failover.
- `tests/unit/pipeline-provenance.test.ts`: host classes; link-chain allowed
  URLs; unlinked URL rejected; aggregator never a fact source; apply portal
  linked from official accepted.
- `tests/unit/pipeline-agent.test.ts`: scripted model actions; fetch/search
  tools; notes compaction; support stripping; budget stop; malformed turn
  repair; resume from notes.
- `tests/unit/pipeline-verifier.test.ts`: ok, fixes, rejection, repair turn,
  same-provider warning, Groq never verifies.
- `tests/unit/pipeline-commit.test.ts`: fake git runner; serialized commits;
  push retry; dry run never commits.
- `tests/unit/pipeline-publish.test.ts`: sources dedupe and cap; cycle merge;
  identity preserved; no evidence/verification fields.
- `tests/unit/pipeline-migrate.test.ts`: old program/lead/candidate fixtures
  become valid new data; idempotent.
- Update `pipeline-route`, `pipeline-run`, `pipeline-discover`,
  `pipeline-search-discovery`, `pipeline-eval`, `apply`, `filters`, `schema`.
- Remove `pipeline-trust`, `pipeline-verify-batch`,
  `pipeline-verify-extraction` tests.
- E2E: remove the trust filter; open the sources disclosure; check Apply
  presence/absence; check the leads page has no score; check about page copy.
- `npm run eval` becomes a deterministic replay of golden agent sessions
  (scripted model turns, fake fetch/search) and verifier decisions. It must
  never call a network or a model.

Gate after each slice: `npm run typecheck`, `npm test`, `npm run build`,
`npm run test:e2e`, `npm run design:shots`, `git diff --check`.

## 18. Documentation changes

- `AGENTS.md` §1: replace the trust-score rules with:
  - official provenance is the gate; no score;
  - one page-level source list; no per-fact URL;
  - per-scholarship verification;
  - a missing deadline says "Not listed", never a guessed date;
  - Apply only for an open/upcoming cycle with a real apply URL;
  - leads stay pointers.
- `docs/design-brief.md` §4, §8, §11: update the proof paragraph, remove the
  trust-panel/verification-badge references, add the sources disclosure to the
  token/component list. Palette and type are unchanged.
- `docs/runbook.md`: replace "Trust score", "Evidence gates the listing",
  "Rejected extractions get one repair", "Warnings", and the old profile
  section with the agent, verifier, scheduler, commits, resume, and a new first
  run. Keep rollback, key rotation, and the demo-banner procedure.
- Mark `docs/superpowers/specs/2026-11-29-discovery-trust-autopublish-design.md`
  as superseded.
- Update `README.md` if it mentions the trust score.

## 19. Migration

`npm run migrate:data` runs `scripts/pipeline/migrate-data-v2.ts`:

- Program: collect `cycle.sources[].url`; add to `program.sources` with title
  `null` and `lastVerified` = the latest source date or `lastUpdated` date; add
  `officialUrl` if the list is empty; delete `trust`, `cycle.verification`,
  `cycle.sources`, `cycle.evidence`, `cycle.confidence`, and block
  `quote`/`sourceUrl`; keep cycles and `programId`.
- **A provisional deadline survives only when its old evidence URL is on the
  source's official host list.** Look up `cycle.evidence` for the `deadline`
  field, compare that `sourceUrl` with `officialHosts` (`host` equals or ends
  with `.<host>`), and keep the date only on a match. Otherwise set
  `dates.deadline` to `null` and drop the evidence. The same rule applies to
  `opens`, `resultsDate`, and `studyStart`. This is the one-time translation of
  the old verification label into the new official-provenance rule; it is why
  the site can stay `live` across the swap.
- Lead: delete `trust` and `evidence`.
- Candidate: keep `candidateId`, `title`, `provider`, `country`,
  `officialUrl`, `sourceId`, `discoveredAt`, `status`; delete
  `evidence`, `trust`, `deadline`, `applyUrl`, and scoring fields.
- The script is idempotent, validates the result with the new schema, and
  refuses to write if any program would have zero cycles or zero sources.
- Commit the migrated data separately from the code change so a rollback is
  clean.

## 20. Rollout

1. Disable the scheduled workflow (done: `disabled_manually`).
2. Land the code, schema, migration, UI, tests, and docs behind the new
   pipeline. Keep the cron disabled.
3. Unit/build/e2e gate on the final tree.
4. With keys in `.env`:
   - `npm run keys -- limits` (print effective table)
   - `npm run keys -- status` (no calls)
   - `npm run keys -- check --live` (one small call per key)
   - `./scripts/run-pipeline-full.sh --dry-run --no-checks --max-items 2`
     (two seeds, no writes, no commits)
5. First heavy live run:
   - `./scripts/run-pipeline-full.sh --profile boost --seed-scope all`
     (89 sessions: 8 known + 81 backlog; add `--max-seeds N` if the key check
     shows less capacity)
   - concurrency = min(configured keys, 6)
   - per-scholarship commits, no push
   - inspect `pipeline/runs/<id>.json`, `pipeline/research/*.json`, and
     `git log`
6. Re-run the gate, then push the data commits.
7. Re-enable the cron only after two clean runs:
   - `PIPELINE_PROFILE=steady`, `PIPELINE_CONCURRENCY=2`,
     `PIPELINE_PUSH=1`, `PIPELINE_RUN_BUDGET_MS=2100000`
   - the workflow runs **one orchestrator**, not the old 10-segment loop. A
     run that hits the 35-minute budget checkpoints and exits `paused`; the
     next run resumes. The remaining 10 minutes cover checkout, install, and
     commits inside the 45-minute job.
   - re-enable `Data pipeline` with `gh workflow enable`.
8. Later runs skip published, fresh, unchanged seeds; only changed, stale, or
   new scholarships spend calls.

## 21. Decisions made in this draft (check these)

These are my calls, not the operator's words. Each is reversible.

1. **Keep leads**, simplified to pointers without trust or evidence. They stay
   `noindex` and outside the tracker, archive, and sitemap.
2. **Keep internal support** for structured facts and `sectionSources` for
   prose, for the verifier and the audit record, but never publish or render
   them. A structured fact without support is dropped.
3. **Move sources to the program level**; cycles no longer carry sources.
4. **Local runs commit per scholarship; CI commits and pushes per
   scholarship.** In CI, each per-scholarship commit also includes the state
   file so resume survives a killed job. The local operator pushes when ready.
5. **Conservative Gemini defaults** (10 RPM / 250 RPD / 250K TPM / 1M TPD)
   with env overrides, because Google publishes no general free-tier table.
   Groq uses the observed table; Cloudflare and OpenRouter use their published
   caps.
6. **The first run verifies with a second Gemini key** from a different
   project. The report records `same-provider-key` and a warning. A configured
   Cloudflare or OpenRouter verifier replaces it without code changes. Groq
   never verifies.
7. **Run-status flips live** after a live run publishes at least one program
   whose verifier outcome is `passed` and does not fail. A `partial`-only run
   does not flip it.
8. **Keep discovery as an optional seed builder.** The agent does the
   per-scholarship search; the old discovery/search passes run only when
   `--discover` is set, so they never double-spend on the heavy run.
9. **The first heavy run is 89 sessions** (8 known + 81 backlog), capped by
   `--max-seeds` if the key check shows less capacity. The 43 monitor sources
   stay out until a public cycle page exists.
10. **A provisional date survives migration only if its old evidence URL is on
    the official host list.** Otherwise it becomes `null` and the UI says "Not
    listed" until the new engine finds it.
11. **Publish and commit are serialized**, and at most one session runs per
    `programId`. A new seed is matched to an existing program by official URL,
    then title/provider/country.
12. **A published scholarship is re-researched** when a tracked source hash
    changes, when it is older than 7 days (open/upcoming) or 30 days
    (closed), or when its deadline is within 30 days. This is the lean-run
    freshness contract.
13. **Vision pages keep the existing image pre-processor.** The agent receives
    text; a Gemini vision call turns an image-only page into text before the
    observation. No raw images are sent through the agent loop.
14. **The agent's searches share one global per-run budget** (40 in `boost`),
    not just the per-session allowance, so 89 sessions cannot exhaust a
    month's search credits in one run.

## 22. Acceptance criteria

- No trust score, band, trust panel, verification badge, or per-field
  `verified`/`provisional` remains in code, data, UI, or docs.
- Every program has at least one source URL; the listing shows one
  tap-to-expand "Where this comes from" panel; no per-fact URL exists.
- A deadline renders as a date only when it is in the verifier's
  `passedFields`; otherwise it says "Not listed". No guessed or "Not
  confirmed" date.
- Apply renders only for an open/upcoming cycle with a non-null apply URL
  whose provenance is allowed and whose `applyUrl` is in `passedFields`.
- Research sessions run in parallel; each holds one leased key; no two
  sessions hold the same key; a 429 cools the key and the session leases the
  next.
- The scheduler enforces RPM/RPD/TPM/TPD per model and group, including Groq
  organization grouping and Gemini project grouping.
- Every completed scholarship produces one commit (and one push in CI); CI
  commits include the state file, and the final run report is committed.
- A stopped run resumes from session notes; published, fresh, unchanged seeds
  are skipped on the next run, and a changed tracked source triggers a
  re-research.
- The heavy run covers the 8 known programs plus the 81 backlog sources (or a
  documented `--max-seeds` subset), and the 43 monitor sources stay out.
- The migration nulls a provisional date whose old evidence URL is not on the
  official host list; it never publishes a non-official date as real.
- `npm run check`, `npm run build`, `npm run test:e2e`, and
  `npm run design:shots` pass; the design rubric is at least 90 with zero
  automatic fails.
- The scheduled workflow stays disabled until two clean live runs; the first
  heavy run is manual and its data is reviewed before push.
