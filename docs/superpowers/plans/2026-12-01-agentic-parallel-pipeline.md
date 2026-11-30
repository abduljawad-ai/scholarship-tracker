# Agentic parallel research pipeline — implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the trust-score, single-shot pipeline with a per-scholarship agent loop, a per-scholarship verifier, a global rate-limit scheduler with exclusive key leases, and per-scholarship commits.

**Architecture:** One in-process orchestrator owns a seed queue, a fixed worker pool, a global scheduler, a serialized publish lock, and a serialized commit queue. Each scholarship runs a bounded research session (`fetch`/`search`/compact notes/`finish`), then a verifier session, then publish and commit. Official provenance is a deterministic gate; there is no trust score and no public per-fact URL.

**Tech Stack:** Node 22, TypeScript, Astro 5, Zod, Vitest, Playwright, tsx. No new runtime dependency.

**Spec:** `docs/superpowers/specs/2026-12-01-agentic-parallel-pipeline-design.md`

## Global Constraints

- No trust score, trust band, trust panel, verification badge, or per-field `verified`/`provisional` in code, data, UI, or docs.
- Every program has at least one page-level source URL. The listing shows one tap-to-expand "Where this comes from (N)" panel. No per-fact URL.
- A deadline renders as a date only when the verifier passed that field. Otherwise it says exactly `Not listed`. Never a guessed date, never `Not confirmed`.
- Apply renders only for an `open` or `upcoming` cycle with `apply.url !== null`, an allowed provenance, and `applyUrl` in the verifier's `passedFields`.
- A fact source is allowed only when it is a `gov`, `edu`, or registry-official host, or is linked from an already-allowed page. An aggregator is a pointer, never a fact source.
- One orchestrator process per state file. Never run two live pipelines against `pipeline/state.json`.
- Secrets are never printed, logged, or committed. `.env` stays gitignored.
- `src/data/run-status.json` changes only through `setRunStatusLive`.
- Keep the Civic Scholar palette, Inter Variable, the existing type/spacing tokens, the skip link, focus rings, the demo/freshness banner, and the 44px touch-target rule.
- No new npm dependency. Use the existing Astro, Zod, Vitest, Playwright, and Node APIs.
- Every task ends with `npm run typecheck`, the touched tests, and a commit. The full gate is Task 17.
- Before the first live run: `npm run keys -- limits`, `npm run keys -- status`, `npm run keys -- check --live`, then a 2-seed dry run.

## Review Focus

These are the inputs and failure modes the spec implies but no single task's happy-path test covers. Each line's test lives in the owning task.

1. An image-only page or scanned PDF: the agent must receive extracted text, not an empty observation, and must not publish an empty draft. (Task 13)
2. An official page whose apply portal is on a different host: the linked portal is allowed; an unlinked aggregator is not. (Task 5)
3. A 429 or 401 in the middle of a session: the lease is released, the key is cooled, the next key is leased, and the notes/observations are not duplicated or lost. (Tasks 8, 9)
4. Two seeds for the same scholarship finishing together: one program file, no lost update, one commit. (Task 12)
5. A tracked page that moves or removes a deadline: the next run re-researches and does not keep the old date. (Task 14)

---

## File Structure

New files:

| Path | Responsibility |
| --- | --- |
| `scripts/pipeline/migrate-data-v2.ts` | One-time program/lead/candidate migration, idempotent, validates before write. |
| `scripts/pipeline/provenance.ts` | Host classes and the allowed-URL parent chain. No scoring. |
| `scripts/pipeline/limits.ts` | Model limits and env overrides. |
| `scripts/pipeline/scheduler.ts` | Exclusive key leases, sliding windows, reservations, groups. |
| `scripts/pipeline/agent/types.ts` | Seed, observation, turn, draft, support, result types. |
| `scripts/pipeline/agent/prompt.ts` | Research system/user prompts and turn schema. |
| `scripts/pipeline/agent/tools.ts` | Fetch, search, image pre-processing, observation shaping. |
| `scripts/pipeline/agent/session.ts` | The bounded research loop and checkpoint/resume. |
| `scripts/pipeline/verifier.ts` | Per-scholarship verification, fixes, `passedFields`. |
| `scripts/pipeline/commit.ts` | Serialized per-scholarship git commit and optional push. |
| `scripts/pipeline/orchestrator.ts` | Seed builder, worker pool, publish lock, result aggregation. |
| `src/components/SourcesPanel.astro` | The one tap-to-expand source list. |

Modified in place: `src/lib/schema.ts`, `src/lib/filters.ts`, `src/lib/apply.ts`, `src/lib/format.ts`, `src/lib/leads.ts`, the listing/home/leads/about pages, `scripts/pipeline/{types,publish,route,run,extract,extract-image,discover,router,state,report,main}.ts`, `scripts/pipeline/search/*`, `scripts/run-pipeline-full.sh`, `.github/workflows/pipeline.yml`, `package.json`, `AGENTS.md`, `docs/design-brief.md`, `docs/runbook.md`.

Deleted: `scripts/pipeline/trust.ts`, `verify.ts`, `verify-batch.ts`, `verify-extraction.ts`, `src/components/VerificationBadge.astro`.

---

### Task 1: Program-level sources and the data migration

**Files:**
- Modify: `src/lib/schema.ts` (add `ProgramSourceSchema`, `ProgramSource`, `Program.sources`)
- Create: `scripts/pipeline/migrate-data-v2.ts`
- Modify: `package.json` (add `"migrate:data": "tsx scripts/pipeline/migrate-data-v2.ts"`)
- Test: `tests/unit/pipeline-migrate.test.ts`, `tests/unit/schema.test.ts`

**Interfaces:**
- Consumes: the old `Program`/`Cycle` shape, `pipeline/sources.json`, `src/data/programs/*.json`.
- Produces:
  ```ts
  export const ProgramSourceSchema: z.ZodType<{ url: string; title: string | null; lastVerified: string }>
  export type ProgramSource = { url: string; title: string | null; lastVerified: string }
  // Task 1 adds `sources?: ProgramSource[]`; Task 3 makes it required and removes the cycle fields.
  export function migrateProgram(input: unknown, officialHosts: string[], today: string): Program
  export function migrateData(options: { root: string; write: boolean }): {
    programs: number; leads: number; candidates: number; changed: string[]; errors: string[]
  }
  ```

- [ ] **Step 1: Write the failing migration test**

```ts
import { migrateProgram } from "../../scripts/pipeline/migrate-data-v2"

const old = {
  programId: "chevening-pakistan",
  title: "Chevening Pakistan",
  // ...minimum valid old program fields...
  cycles: [{
    cycleId: "2026",
    sources: [
      { url: "https://www.chevening.org/scholarship/pakistan/", type: "official-page", lastVerified: "2026-11-20" },
      { url: "https://www.chevening.org/scholarship/pakistan/", type: "official-page", lastVerified: "2026-11-29" },
      { url: "https://www.chevening.org/scholarships/", type: "official-page", lastVerified: "2026-11-21" },
    ],
  }],
}

it("collects and dedupes cycle sources into the program source list", () => {
  const migrated = migrateProgram(old, ["chevening.org"], "2026-12-01")
  expect(migrated.sources).toEqual([
    { url: "https://www.chevening.org/scholarship/pakistan/", title: null, lastVerified: "2026-11-29" },
    { url: "https://www.chevening.org/scholarships/", title: null, lastVerified: "2026-11-21" },
  ])
})

it("is idempotent", () => {
  const once = migrateProgram(old, ["chevening.org"], "2026-12-01")
  expect(migrateProgram(once, ["chevening.org"], "2026-12-01")).toEqual(once)
})
```

- [ ] **Step 2: Run it and see it fail**

Run: `npx vitest run tests/unit/pipeline-migrate.test.ts`
Expected: FAIL because `migrate-data-v2.ts` does not exist.

- [ ] **Step 3: Add the schema field and `migrateProgram`**

In `src/lib/schema.ts`, add `ProgramSourceSchema` (HTTPS URL, nullable title, `YYYY-MM-DD` date, strict) and `sources: z.array(ProgramSourceSchema).optional()` on `Program`. In `migrate-data-v2.ts`, collect every `cycle.sources[].url`, dedupe by normalized URL, keep the latest `lastVerified`, set `title: null`, and add `officialUrl` when the list is empty. Read `pipeline/sources.json` to map `programId -> officialHosts`; a program with no registry source uses the host of its `officialUrl`. `migrateData` writes atomically only when the result parses with `parseProgram`.

- [ ] **Step 4: Run the test and the schema tests**

Run: `npx vitest run tests/unit/pipeline-migrate.test.ts tests/unit/schema.test.ts`
Expected: PASS.

- [ ] **Step 5: Run the migration on the real data**

Run: `npm run migrate:data`
Expected: every `src/data/programs/*.json` gains a non-empty `sources` array; `git diff` shows only added `sources`.

- [ ] **Step 6: Commit**

```bash
git add src/lib/schema.ts scripts/pipeline/migrate-data-v2.ts package.json tests/unit/pipeline-migrate.test.ts tests/unit/schema.test.ts src/data
git commit -m "feat(data): add program-level source lists and migrate existing data"
```

---

### Task 2: Source panel, no trust UI, simpler Apply and filters

**Files:**
- Create: `src/components/SourcesPanel.astro`
- Modify: `src/pages/listing/[slug].astro`, `src/components/StatusPanel.astro`, `src/components/ListingCard.astro`, `src/components/CompactFilters.astro`
- Modify: `src/lib/apply.ts`, `src/lib/filters.ts`, `src/lib/format.ts`, `src/lib/leads.ts`
- Modify: `src/pages/about.astro`, `src/pages/leads/index.astro`
- Modify: `src/styles/global.css`
- Delete: `src/components/VerificationBadge.astro` (after all imports are gone)
- Test: `tests/unit/apply.test.ts`, `tests/unit/filters.test.ts`, `tests/e2e/home.spec.ts`, `tests/e2e/listing.spec.ts`, `tests/e2e/leads.spec.ts`

**Interfaces:**
- Consumes: `ProgramSource` from Task 1; `Cycle`, `Program`, `Lead` from the schema.
- Produces:
  ```ts
  // SourcesPanel.astro
  interface Props { sources: ProgramSource[]; checkedAt: string | null }
  // apply.ts
  export function canApply(cycle: Cycle): boolean
  export function applyReason(cycle: Cycle): string
  // format.ts
  export function formatDeadline(date: string | null): string // null -> "Not listed"
  // filters.ts
  export interface ProgramIndexEntry {
    programId: string; slug: string; title: string; provider: string; country: string
    fundedLevels: StudyLevel[]; applicantStages: StudyLevel[]; nextDeadline: string | null
    fundingType: FundingType; status: "active" | "archived"; firstSeen: string
    likelyEligibleFor: StudyLevel[]; lastChecked: string | null; sourceCount: number
    kind: "program" | "lead"; lifecycle: "active" | "closed" | "unknown"
    sourceUrl?: string
  }
  export interface FilterState { query; level; country?; currentLevel; eligibleOnly; funding; deadlineWindow; status }
  ```

- [ ] **Step 1: Write the failing unit tests**

```ts
it("applies only for an open cycle with a URL, without a verification label", () => {
  expect(canApply({ ...cycle, status: "open", apply: { ...cycle.apply, url: "https://x.org/apply" } })).toBe(true)
  expect(canApply({ ...cycle, status: "closed", apply: { ...cycle.apply, url: "https://x.org/apply" } })).toBe(false)
  expect(canApply({ ...cycle, status: "open", apply: { ...cycle.apply, url: null } })).toBe(false)
})

it("renders a missing deadline as Not listed", () => {
  expect(formatDeadline(null)).toBe("Not listed")
})

it("has no trust filter", () => {
  const filters = { query: "", level: "all", currentLevel: "none", eligibleOnly: false, funding: "all", deadlineWindow: "all", status: "all" }
  expect(filterIndex(entries, filters as FilterState, new Date("2026-12-01"))).toHaveLength(entries.length)
})
```

- [ ] **Step 2: Run the tests and see them fail**

Run: `npx vitest run tests/unit/apply.test.ts tests/unit/filters.test.ts`
Expected: FAIL on the old verification-based behavior.

- [ ] **Step 3: Implement the source panel and the simpler model**

`SourcesPanel.astro` renders:

```astro
<details class="sources-panel">
  <summary>Where this comes from ({sources.length})</summary>
  <ul>
    {sources.map((source) => (
      <li>
        <a href={source.url} rel="noopener noreferrer" target="_blank">
          <span>{source.title ?? new URL(source.url).hostname}</span>
          <span class="sources-panel__host">{new URL(source.url).hostname}</span>
          <Icon name="external" size={14} />
        </a>
      </li>
    ))}
  </ul>
</details>
```

Each row is at least 44px tall with an 8px gap; the summary is a 44px target; the panel is styled from `--color-*` tokens only. In `[slug].astro`, remove the trust panel, `needsCheck`, `hasEvidence`, and every `VerificationBadge`; render `SourcesPanel` after the answer-first header. Sections show when their data is non-empty. `StatusPanel` keeps the deadline, official link, tracker, and source count. `ListingCard` shows `Sources N · Checked <date>` instead of a trust badge/score. `CompactFilters` drops the Trust select. `apply.ts` and `format.ts` lose the verification argument. `filters.ts` drops `trust`/`trustLabel`/`deadlineVerified`; `deadlineWindow` uses `nextDeadline !== null`; `sourceCount` and `lastChecked` read `program.sources`. `about.astro` replaces the quote proof with a source-list explanation and one live example from `program.sources`. `leads/index.astro` and `leads.ts` show `Unconfirmed pointer`, no score or factors.

- [ ] **Step 4: Run the unit tests and the build**

Run: `npx vitest run tests/unit/apply.test.ts tests/unit/filters.test.ts && npm run build`
Expected: PASS and 21 pages built.

- [ ] **Step 5: Update the E2E tests**

In `tests/e2e/home.spec.ts`, remove the trust filter assertion. In `tests/e2e/listing.spec.ts`, assert `Where this comes from` is visible, its rows link to the source URLs, and `How we checked` is absent. In `tests/e2e/leads.spec.ts`, assert no `Trust score` text. Run: `npm run test:e2e`.
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add src tests
git commit -m "feat(ui): show one source panel and remove the trust UI"
```

---

### Task 3: Public schema v2 and publish without trust/evidence

**Files:**
- Modify: `src/lib/schema.ts` (remove `TrustSchema`, `TRUST_BANDS`, `Program.trust`, `Cycle.verification`, `Cycle.sources`, `Cycle.evidence`, `Cycle.confidence`, `DetailBlock.quote/sourceUrl`, `Lead.trust/evidence`; make `Program.sources` required)
- Modify: `scripts/pipeline/publish.ts`
- Modify: `scripts/pipeline/route.ts` (stop writing `trust`)
- Modify: `scripts/pipeline/run.ts` (stop passing `verifiedFields`/`guideVerified`)
- Modify: `scripts/pipeline/migrate-data-v2.ts` (strip old fields; keep official-host provisional dates)
- Modify: `scripts/pipeline/types.ts` (remove `Candidate.trust`; keep `EvidenceFact` only if the old extractor still uses it)
- Modify: `tests/unit/pipeline-publish.test.ts`, `pipeline-route.test.ts`, `pipeline-run.test.ts`, `pipeline-migrate.test.ts`, `schema.test.ts`, `apply.test.ts`, `filters.test.ts`
- Delete data fields in: `src/data/programs/*.json`, `src/data/leads/*.json`, `pipeline/candidates.json`

**Interfaces:**
- Consumes: `Program.sources` from Task 1; the old `Extraction` shape.
- Produces:
  ```ts
  export interface MergeOptions { today: string; now: Date }
  export function mergeExtraction(program: Program, extraction: Extraction, source: SourceConfig, options: MergeOptions): Program
  export function createProgramFromExtraction(input: {
    programId; title; provider; providerType; country; officialUrl; extraction; source; today; now
  }): Program
  export function refreshProgramSources(existing: ProgramSource[], urls: string[], today: string): ProgramSource[]
  ```

- [ ] **Step 1: Write the failing publish test**

```ts
it("merges a cycle without writing verification, evidence, confidence, or trust", () => {
  const merged = mergeExtraction(program, extraction, source, { today: "2026-12-01", now: new Date("2026-12-01T00:00:00Z") })
  const cycle = merged.cycles.find((item) => item.cycleId === "2027")!
  expect(cycle.dates.deadline).toBe("2027-01-15")
  expect(cycle.apply.url).toBe("https://www.chevening.org/apply/")
  expect("verification" in cycle).toBe(false)
  expect("evidence" in cycle).toBe(false)
  expect("trust" in merged).toBe(false)
  expect(merged.sources.some((s) => s.url === source.pageUrls[0])).toBe(true)
})
```

- [ ] **Step 2: Run it and see it fail**

Run: `npx vitest run tests/unit/pipeline-publish.test.ts`
Expected: FAIL because the old publish writes the removed fields.

- [ ] **Step 3: Implement the schema and publish change**

Remove the trust schema and every removed field from `src/lib/schema.ts`. `Program.sources` becomes `z.array(ProgramSourceSchema).min(1)`. In `publish.ts`, `mergeExistingCycle` writes dates and apply directly; `createCycle` writes dates/apply directly; `refreshProgramSources` adds `source.pageUrls` (deduped, latest date); `mergeExtraction` no longer reads `extraction` evidence; `createProgramFromExtraction` no longer takes `trust`, `verifiedFields`, or `guideVerified`. In `route.ts`, delete `trustRecord`, `assessTrust`, and the `trust` field on candidates; keep the existing publish/lead decision using the source's `officialHosts` until Task 4 replaces it. In `run.ts`, call `mergeExtraction` with `{today, now}` and drop the verified-field arguments.

- [ ] **Step 4: Extend the migration and run it**

In `migrateProgram`, after adding `sources`, delete `trust`, `cycle.verification`, `cycle.sources`, `cycle.evidence`, `cycle.confidence`, and block `quote`/`sourceUrl`. For each date field and the apply URL, keep the value only when it was `verified` **or** its old evidence URL is on `officialHosts`; otherwise set it to `null`. Delete `lead.trust` and `lead.evidence`. Keep only the audit fields on candidates. Run `npm run migrate:data` then `npm run migrate:data` again; the second run must report zero changes.

- [ ] **Step 5: Run the touched tests and the build**

Run: `npx vitest run tests/unit/pipeline-publish.test.ts tests/unit/pipeline-route.test.ts tests/unit/pipeline-run.test.ts tests/unit/pipeline-migrate.test.ts tests/unit/schema.test.ts && npm run build`
Expected: PASS and 21 pages built.

- [ ] **Step 6: Commit**

```bash
git add src scripts/pipeline tests pipeline/candidates.json
git commit -m "refactor(data): remove the public trust and verification model"
```

---

### Task 4: Delete the trust/verify code and simplify routing

**Files:**
- Delete: `scripts/pipeline/trust.ts`, `scripts/pipeline/verify.ts`, `scripts/pipeline/verify-batch.ts`, `scripts/pipeline/verify-extraction.ts`
- Delete: `tests/unit/pipeline-trust.test.ts`, `pipeline-verify-batch.test.ts`, `pipeline-verify-extraction.test.ts`
- Modify: `scripts/pipeline/route.ts`, `scripts/pipeline/run.ts`, `scripts/pipeline/extract.ts`, `scripts/pipeline/extract-image.ts`, `scripts/pipeline/discover.ts`, `scripts/pipeline/search/discover.ts`, `scripts/pipeline/types.ts`, `scripts/pipeline/eval.ts`
- Modify: `tests/unit/pipeline-route.test.ts`, `pipeline-run.test.ts`, `pipeline-extract.test.ts`, `pipeline-extract-image.test.ts`, `pipeline-discover.test.ts`, `pipeline-search-discovery.test.ts`, `pipeline-eval.test.ts`

**Interfaces:**
- Consumes: Task 3's schema and publish.
- Produces:
  ```ts
  // route.ts: a candidate publishes only when its final URL is on the source's official hosts.
  export function routeCandidates(options: RouteOptions): Promise<RouteResult>
  // run.ts: extraction -> merge -> write. No verifyExtraction call.
  export function runPipeline(options: RunOptions): Promise<RunResult>
  // discover.ts: no evidence, deadline, applyUrl, or trust on a candidate.
  export function candidateFromPage(draft: DiscoveredPage, page: PageSnapshot, meta: PageMeta, existing: Candidate[], today: string, now: Date): Candidate | null
  ```

- [ ] **Step 1: Write the failing route test**

```ts
it("publishes an official candidate and makes an off-host candidate a lead", async () => {
  const result = await routeCandidates({ ...options, candidates: [official, offHost] })
  expect(result.programs.map((p) => p.programId)).toContain("official-program")
  expect(result.routed.find((r) => r.candidateId === offHost.candidateId)?.destination).toBe("lead")
})
```

- [ ] **Step 2: Run it and see it fail**

Run: `npx vitest run tests/unit/pipeline-route.test.ts`
Expected: FAIL because the old route still calls `assessTrust`/`verifyExtraction`.

- [ ] **Step 3: Delete and simplify**

Remove `trust.ts` and the three verify modules. In `route.ts`, replace the trust/verify block with a host check: `candidate.officialUrl` is allowed when its host equals or ends with `.<host>` for a source `officialHosts` entry; an allowed candidate publishes, an unknown/off-host candidate becomes a lead, and an empty/invalid candidate is rejected. Keep the existing duplicate title/host guard. In `run.ts`, remove the `verifyExtraction` import and call; pass the extraction straight to `mergeExtraction`. In `extract.ts`, remove `EvidenceSchema` and the evidence field from `ExtractedCycle`; `validateExtraction` checks dates and apply URL shape only. In `extract-image.ts`, remove the second-model confirmation and evidence; return text/facts. In `discover.ts` and `search/discover.ts`, `candidateFromPage` keeps `title`, `provider`, `country`, `officialUrl`, `sourceId`, `discoveredVia`; drop `deadline`, `applyUrl`, `evidence`, `trust`, and the quote checks. Remove `EvidenceFact` from `types.ts` if no longer used. Rewrite `eval.ts`/fixtures to the simplified extraction shape or mark the old eval cases as skipped until Task 9's agent fixtures land.

- [ ] **Step 4: Run the touched tests and the full unit suite**

Run: `npm test`
Expected: PASS. If a test still asserts a removed field, delete that assertion, not the behavior it protects.

- [ ] **Step 5: Commit**

```bash
git add scripts tests
git commit -m "refactor(pipeline): delete trust scoring and batch verification"
```

---

### Task 5: Provenance gate

**Files:**
- Create: `scripts/pipeline/provenance.ts`
- Test: `tests/unit/pipeline-provenance.test.ts`

**Interfaces:**
- Consumes: `PageSnapshot`, `extractLinks` from `html.ts`, `normalizeUrl` from `text.ts`.
- Produces:
  ```ts
  export type HostClass = "gov" | "edu" | "official-provider" | "aggregator" | "unknown"
  export function classifyHost(url: string, officialHosts?: string[]): HostClass
  export function hostAllowed(url: string, officialHosts: string[]): boolean
  export function normalizeUrlKey(url: string): string
  export function linkAppearsInPage(url: string, page: Pick<PageSnapshot, "text" | "html" | "finalUrl">): boolean
  export interface UrlProvenance { url: string; parentUrl: string | null; class: HostClass; allowed: boolean; title: string | null }
  export class ProvenanceTracker {
    constructor(seedUrl: string, officialHosts: string[])
    allows(url: string): boolean
    record(url: string, parentUrl: string, page: PageSnapshot): { allowed: boolean; reason: string }
    sources(): UrlProvenance[]
  }
  ```

- [ ] **Step 1: Write the failing tests**

```ts
it("classifies gov, edu, registry, aggregator, and unknown hosts", () => {
  expect(classifyHost("https://www.hec.gov.pk/")).toBe("gov")
  expect(classifyHost("https://www.aku.edu/")).toBe("edu")
  expect(classifyHost("https://www.chevening.org/", ["chevening.org"])).toBe("official-provider")
  expect(classifyHost("https://www.scholars4dev.com/")).toBe("aggregator")
  expect(classifyHost("https://example.com/")).toBe("unknown")
})

it("allows a linked apply portal but not an unlinked aggregator", () => {
  const tracker = new ProvenanceTracker("https://www.chevening.org/scholarship/pakistan/", ["chevening.org"])
  const seed = { finalUrl: "https://www.chevening.org/scholarship/pakistan/", text: "Apply at https://apply.chevening.org/", html: '<a href="https://apply.chevening.org/">Apply</a>' }
  expect(tracker.record("https://apply.chevening.org/", seed.finalUrl, seed as never).allowed).toBe(true)
  expect(tracker.record("https://scholars4dev.com/x", seed.finalUrl, seed as never).allowed).toBe(false)
})
```

- [ ] **Step 2: Run it and see it fail**

Run: `npx vitest run tests/unit/pipeline-provenance.test.ts`
Expected: FAIL because the module does not exist.

- [ ] **Step 3: Implement the module**

Reuse the host logic from the deleted `trust.ts`: strip `www`, match an exact host or a `.<host>` suffix, keep the aggregator set. `record` allows a URL when its host is allowed **or** its parent is already allowed and the URL appears as an `href` in the parent's HTML or as a raw URL in the parent's text. Normalize redirects with `page.finalUrl` and record both. `sources()` returns the deduped list in first-read order with the parent chain.

- [ ] **Step 4: Run the test**

Run: `npx vitest run tests/unit/pipeline-provenance.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add scripts/pipeline/provenance.ts tests/unit/pipeline-provenance.test.ts
git commit -m "feat(pipeline): add the official provenance gate"
```

---

### Task 6: Provider token usage and state accounting

**Files:**
- Modify: `scripts/pipeline/types.ts` (`TokenUsage`, `ProviderResult`, `AiResponse.usage`, `KeyUsage.tokensByDay`, `ProviderUsage.tokensByDay`)
- Modify: `scripts/pipeline/providers/gemini.ts`, `groq.ts`, `cloudflare.ts`, `openrouter.ts`
- Modify: `scripts/pipeline/state.ts` (`recordProviderTokens`)
- Modify: every caller of `Provider.complete` (`router.ts`, `extract.ts`, `extract-image.ts`, `discover.ts`, `keys.ts`, tests)
- Test: `tests/unit/pipeline-provider-usage.test.ts`, `tests/unit/pipeline-state.test.ts`

**Interfaces:**
- Consumes: the existing provider HTTP clients.
- Produces:
  ```ts
  export interface TokenUsage { inputTokens: number; outputTokens: number }
  export interface ProviderResult { text: string; usage?: TokenUsage }
  export interface Provider { id: ProviderId; model: string; complete(request: AiRequest, signal: AbortSignal): Promise<ProviderResult> }
  export interface AiResponse { text; providerId; model; keyLabel?; usage?: TokenUsage }
  export function recordProviderTokens(state: PipelineState, providerId: ProviderId, day: string, keyLabel: string | undefined, usage: TokenUsage): PipelineState
  ```

- [ ] **Step 1: Write the failing usage test**

```ts
it("reads Gemini usage metadata", async () => {
  const provider = createGeminiProvider({ apiKey: "k", model: "gemini-test" }, fakeFetch({
    candidates: [{ content: { parts: [{ text: "{}" }] } }],
    usageMetadata: { promptTokenCount: 1200, candidatesTokenCount: 80 },
  }))
  const result = await provider.complete(request, AbortSignal.timeout(1000))
  expect(result.text).toBe("{}")
  expect(result.usage).toEqual({ inputTokens: 1200, outputTokens: 80 })
})

it("records token totals for the key and the provider", () => {
  const next = recordProviderTokens(emptyState(), "gemini", "2026-12-01", "gemini:1", { inputTokens: 10, outputTokens: 5 })
  expect(next.providers.gemini?.tokensByDay["2026-12-01"]).toBe(15)
  expect(next.providers.gemini?.keys?.["gemini:1"]?.tokensByDay["2026-12-01"]).toBe(15)
})
```

- [ ] **Step 2: Run it and see it fail**

Run: `npx vitest run tests/unit/pipeline-provider-usage.test.ts`
Expected: FAIL because `complete` returns a string and state has no token totals.

- [ ] **Step 3: Implement usage parsing and accounting**

Gemini reads `usageMetadata.promptTokenCount` / `candidatesTokenCount`; Groq reads `usage.prompt_tokens` / `completion_tokens`; OpenRouter reads `usage.prompt_tokens` / `completion_tokens`; Cloudflare estimates `ceil((system+user)/4)` and `ceil(text.length/4)`. Change every `Provider.complete` caller to use `result.text`. `recordProviderTokens` adds to `providers[].tokensByDay` and `providers[].keys[label].tokensByDay`; `pruneState` prunes both with the existing 35-day call history. Update `PipelineStateSchema` for the new optional fields so old state still loads.

- [ ] **Step 4: Run the new test and the full unit suite**

Run: `npx vitest run tests/unit/pipeline-provider-usage.test.ts tests/unit/pipeline-state.test.ts && npm test`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add scripts tests
git commit -m "feat(pipeline): account for provider token usage"
```

---

### Task 7: Model limits and the rate-limit scheduler

**Files:**
- Create: `scripts/pipeline/limits.ts`, `scripts/pipeline/scheduler.ts`
- Modify: `scripts/pipeline/config.ts` (expose limits, concurrency, lease wait, run budget)
- Modify: `scripts/pipeline/types.ts` (`LimitsConfig`, scheduler types)
- Test: `tests/unit/pipeline-limits.test.ts`, `tests/unit/pipeline-scheduler.test.ts`

**Interfaces:**
- Consumes: `StateStore`, `keyReady`, `recordProviderCall`, `recordProviderTokens`, `classifyFailure`, `todayInPakistan`.
- Produces:
  ```ts
  export interface ModelLimits { rpm: number; rpd: number; tpm: number; tpd: number }
  export interface LimitEntry { providerId: ProviderId; model: string; limits: ModelLimits; scope: "org" | "project" | "account" | "key" }
  export function defaultLimits(providerId: ProviderId, model: string): LimitEntry
  export function loadLimits(env: Record<string, string | undefined>): Partial<Record<ProviderId, LimitEntry>>
  export class RequestTooLargeError extends Error {}
  export class NoCapacityError extends Error {}
  export interface LeaseRequest { task: AiTask; providerId?: ProviderId; estimatedInputTokens: number; maxOutputTokens: number; excludeKeys?: string[]; excludeProviders?: ProviderId[] }
  export interface KeyLease {
    providerId: ProviderId; label: string; model: string; group: string
    reserve(tokens: number): boolean
    reconcile(usage: TokenUsage): void
    release(result?: { failed?: boolean; failure?: FailureClassification; usage?: TokenUsage }): void
  }
  export class RateLimitScheduler {
    constructor(deps: { config: PipelineConfig; store: StateStore; now?: () => Date; sleep?: (ms: number) => Promise<void> })
    lease(request: LeaseRequest): Promise<KeyLease>
    available(request: { task: AiTask; excludeProviders?: ProviderId[]; excludeKeys?: string[] }): ProviderId[]
    snapshot(): Array<{ group: string; requests: number; tokens: number; dayRequests: number; dayTokens: number }>
  }
  ```

- [ ] **Step 1: Write the failing scheduler tests**

```ts
it("leases a key exclusively", async () => {
  const scheduler = new RateLimitScheduler({ config: configWithGemini(["gemini:1", "gemini:2"]), store: createMemoryStore(), now: () => new Date("2026-12-01T10:00:00Z") })
  const a = await scheduler.lease({ task: "extract", estimatedInputTokens: 100, maxOutputTokens: 100 })
  const b = await scheduler.lease({ task: "extract", estimatedInputTokens: 100, maxOutputTokens: 100 })
  expect(a.label).not.toBe(b.label)
})

it("waits for the minute window instead of overshooting RPM", async () => {
  let now = new Date("2026-12-01T10:00:00Z")
  const scheduler = new RateLimitScheduler({ config: configWithLimits({ rpm: 1, rpd: 10, tpm: 10_000, tpd: 10_000 }), store: createMemoryStore(), now: () => now, sleep: async (ms) => { now = new Date(now.getTime() + ms) } })
  const a = await scheduler.lease({ task: "extract", estimatedInputTokens: 10, maxOutputTokens: 10 })
  a.release({ usage: { inputTokens: 10, outputTokens: 10 } })
  const b = await scheduler.lease({ task: "extract", estimatedInputTokens: 10, maxOutputTokens: 10 })
  expect(now.getTime()).toBeGreaterThanOrEqual(Date.parse("2026-12-01T10:01:00Z"))
  expect(b.label).toBe(a.label)
})

it("rejects a call larger than the group's TPM", async () => {
  const scheduler = new RateLimitScheduler({ config: configWithLimits({ rpm: 10, rpd: 10, tpm: 100, tpd: 1000 }), store: createMemoryStore() })
  await expect(scheduler.lease({ task: "extract", estimatedInputTokens: 100, maxOutputTokens: 100 })).rejects.toBeInstanceOf(RequestTooLargeError)
})

it("groups Groq keys in one organization", async () => { /* two keys, one 429 org cooldown, both unavailable */ })
```

- [ ] **Step 2: Run them and see them fail**

Run: `npx vitest run tests/unit/pipeline-scheduler.test.ts`
Expected: FAIL because the modules do not exist.

- [ ] **Step 3: Implement the limits table and scheduler**

`defaultLimits` returns the §11 table: Groq 30/1000/8000/200000 org; Cloudflare 20/100/0/0 account; OpenRouter 20/50/0/0 account; Gemini 10/250/250000/1000000 project. Env overrides `GEMINI_RPM` etc. The scheduler keeps in-memory sliding windows (60s) per group and persisted day totals per key. A group is `groq:<orgId>` (from state) or `groq:default`, `gemini:<project>` from `GEMINI_PROJECT_<n>` or the key label, and `cloudflare`/`openrouter`. `lease` tries providers in `config.routing[task]` order (or the requested provider), skips excluded/cooling/disabled keys, computes `earliestWait`, and either returns a lease with a reservation or sleeps. `reserve` deducts the estimate; `reconcile` adds the difference; `release` with a failure applies `applyKeyFailure`/`coolKeyGroup`. Persist calls/tokens with `recordProviderCall`/`recordProviderTokens`.

- [ ] **Step 4: Run the scheduler and limits tests**

Run: `npx vitest run tests/unit/pipeline-limits.test.ts tests/unit/pipeline-scheduler.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add scripts/pipeline/limits.ts scripts/pipeline/scheduler.ts scripts/pipeline/config.ts scripts/pipeline/types.ts tests/unit/pipeline-limits.test.ts tests/unit/pipeline-scheduler.test.ts
git commit -m "feat(pipeline): schedule keys against per-model rate limits"
```

---

### Task 8: Make the router lease through the scheduler

**Files:**
- Modify: `scripts/pipeline/router.ts`
- Modify: `scripts/pipeline/main.ts` (construct the scheduler before the router)
- Modify: `scripts/pipeline/discover.ts`, `extract.ts`, `extract-image.ts`, `search/*` only if their `AiResponse` usage handling needs it
- Test: `tests/unit/pipeline-router.test.ts` (new or existing)

**Interfaces:**
- Consumes: `RateLimitScheduler`, `createProvider`, the `Router` interface.
- Produces:
  ```ts
  export function createRouter(deps: { config: PipelineConfig; store: StateStore; scheduler: RateLimitScheduler; fetchImpl?: FetchLike }): Router
  // Router.complete returns AiResponse with usage and keyLabel; it leases for one call and releases after.
  ```

- [ ] **Step 1: Write the failing router test**

```ts
it("leases a key for each call and records usage", async () => {
  const scheduler = new RateLimitScheduler({ config, store })
  const router = createRouter({ config, store, scheduler, fetchImpl: fake })
  const response = await router.complete({ task: "extract", system: "s", user: "u", temperature: 0, maxOutputTokens: 10 })
  expect(response.keyLabel).toBe("gemini:1")
  expect(response.usage?.inputTokens).toBeGreaterThan(0)
})
```

- [ ] **Step 2: Run it and see it fail**

Run: `npx vitest run tests/unit/pipeline-router.test.ts`
Expected: FAIL because `createRouter` does not take a scheduler.

- [ ] **Step 3: Implement the scheduler-backed router**

For each call, `scheduler.lease({ task, estimatedInputTokens: ceil((system.length + user.length)/4), maxOutputTokens })`. Build the provider with `createProvider(id, {...settings, apiKey}, fetchImpl)`, call `complete`, `lease.reconcile(usage)`, `lease.release({usage})`, and return `AiResponse` with `usage`/`keyLabel`. On failure, `lease.release({failed:true, failure})` and retry with `excludeKeys` plus the failed label, up to `config.maxAttempts`. If no capacity, throw `ProvidersExhaustedError` (existing class) so the old callers pause as before. `available` delegates to `scheduler.available`.

- [ ] **Step 4: Run the router test and the full suite**

Run: `npx vitest run tests/unit/pipeline-router.test.ts && npm test`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add scripts tests
git commit -m "refactor(pipeline): route every AI call through the scheduler"
```

---

### Task 9: Research agent session

**Files:**
- Create: `scripts/pipeline/agent/types.ts`, `agent/prompt.ts`, `agent/tools.ts`, `agent/session.ts`
- Modify: `scripts/pipeline/types.ts` (re-export or add `ProgramDraft`/`SupportFact` if shared)
- Test: `tests/unit/pipeline-agent.test.ts`

**Interfaces:**
- Consumes: `RateLimitScheduler`, `createProvider`, `PageSnapshot`, `ProvenanceTracker`, `fetchText`, `robotsAllows`, `createSearchClient`, `extract-image` (Task 13).
- Produces:
  ```ts
  export interface ResearchSeed {
    seedId: string; programId: string | null; title: string; provider: string; country: string | null
    officialUrl: string; officialHosts: string[]; sourceId?: string
  }
  export interface SourceNote { url: string; title: string | null; parentUrl: string | null; class: HostClass }
  export interface SupportFact { field: string; value: unknown; sourceUrl: string; quote: string }
  export interface ProgramDraft { title; provider; providerType; country; fundedLevels; applicantStages; fields; eligibility; funding; guide; cycles; details; sources }
  export interface Observation { url: string; finalUrl: string; status: number; title: string | null; text: string; truncated: boolean }
  export interface AgentTurnResponse {
    notes: string
    next: { action: "fetch"; url: string; from: string; focus?: string }
        | { action: "search"; query: string }
        | { action: "finish" }
    draft?: ProgramDraft
    support?: SupportFact[]
    sectionSources?: Record<string, string[]>
  }
  export interface ResearchResult {
    status: "finished" | "budget" | "failed"; notes: string; sources: SourceNote[]
    draft: ProgramDraft | null; support: SupportFact[]; sectionSources: Record<string, string[]>
    turns: number; fetches: number; searches: number; inputTokens: number; outputTokens: number
    warnings: string[]; error: string | null
  }
  export function runResearchSession(deps: {
    config: PipelineConfig; store: StateStore; scheduler: RateLimitScheduler; fetchImpl: FetchLike
    seed: ResearchSeed; existing: Program | null; budget: AgentBudget; checkpoint?: SessionCheckpoint
    complete?: (request: AiRequest, lease: KeyLease) => Promise<AiResponse>
    fetchPage?: (url: string, from: string, focus?: string) => Promise<Observation>
    search?: (query: string) => Promise<SearchObservation[]>
  }): Promise<ResearchResult>
  ```

- [ ] **Step 1: Write the failing session test**

```ts
it("fetches, compacts notes, and finishes with a draft", async () => {
  const turns = [
    { notes: "chevening page", next: { action: "fetch", url: "https://www.chevening.org/scholarship/pakistan/", from: "https://www.chevening.org/" } },
    { notes: "deadline 2027-01-15", next: { action: "finish" }, draft: draftFixture, support: supportFixture, sectionSources: {} },
  ]
  const result = await runResearchSession({ ...deps, complete: scripted(turns) })
  expect(result.status).toBe("finished")
  expect(result.draft?.cycles[0].dates.deadline).toBe("2027-01-15")
  expect(result.turns).toBe(2)
})

it("drops a structured fact with no support", async () => {
  const result = await runResearchSession({ ...deps, complete: scripted([{ notes: "x", next: { action: "finish" }, draft: draftFixture, support: [], sectionSources: {} }]) })
  expect(result.draft?.cycles[0].dates.deadline).toBeNull()
})

it("stops at the turn budget and checkpoints the notes", async () => {
  const result = await runResearchSession({ ...deps, budget: { turns: 1, fetches: 1, searches: 0, images: 0, inputTokens: 1000, outputTokens: 100 }, complete: scripted([fetchTurn]) })
  expect(result.status).toBe("budget")
  expect(result.notes).toContain("chevening")
})
```

- [ ] **Step 2: Run them and see them fail**

Run: `npx vitest run tests/unit/pipeline-agent.test.ts`
Expected: FAIL because the modules do not exist.

- [ ] **Step 3: Implement the prompt, tools, and loop**

`prompt.ts` exports `RESEARCH_SYSTEM`, `buildResearchRequest(input): AiRequest`, and `parseAgentTurn(text): AgentTurnResponse` (Zod strict, one repair on malformed JSON). `tools.ts` exports `createAgentTools({ tracker, fetchImpl, config, store, seed })` with `fetch(url, from, focus)` (robots check, cache, 8,000-char observation, optional focus window) and `search(query)` (uses `createSearchClient.searchAll([query])`, filters to allowed hosts, marks `fetchable`). `session.ts` holds a session lease from `scheduler.lease`, builds each request from `notes + lastObservation + sources + budget`, calls the model through the lease (reserve/reconcile), validates and applies the action, strips unsupported structured facts at `finish`, and returns a `ResearchResult`. A 429 releases the lease, cools the key, and leases the next key; the current observation is retried once, not duplicated. The session never publishes.

- [ ] **Step 4: Run the agent tests**

Run: `npx vitest run tests/unit/pipeline-agent.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add scripts/pipeline/agent tests/unit/pipeline-agent.test.ts
git commit -m "feat(pipeline): add the per-scholarship research agent"
```

---

### Task 10: Per-scholarship verifier

**Files:**
- Create: `scripts/pipeline/verifier.ts`
- Create: `pipeline/prompts/verify-program.md`
- Test: `tests/unit/pipeline-verifier.test.ts`

**Interfaces:**
- Consumes: `ProgramDraft`, `SupportFact`, `Observation`, `RateLimitScheduler`, the router/provider factory.
- Produces:
  ```ts
  export interface VerifyProblem { field: string; problem: string }
  export interface VerifyResult {
    ok: boolean; problems: VerifyProblem[]; fixes: Record<string, unknown>
    passedFields: string[]; provider: ProviderId; keyLabel: string | null; warning: string | null
  }
  export function buildVerifyRequest(input: { draft: ProgramDraft; support: SupportFact[]; sources: SourceNote[]; excerpts: Observation[] }): AiRequest
  export function applyVerifierFixes(draft: ProgramDraft, fixes: Record<string, unknown>): ProgramDraft
  export function computePassedFields(draft: ProgramDraft, problems: VerifyProblem[], fixes: Record<string, unknown>): string[]
  export async function verifyProgram(deps: {
    router: Router; draft: ProgramDraft; support: SupportFact[]; sources: SourceNote[]
    excerpts: Observation[]; researchProvider: ProviderId; promptsDir: string; today: string
    repair?: (problems: VerifyProblem[]) => Promise<ProgramDraft | null>
  }): Promise<VerifyResult>
  ```

- [ ] **Step 1: Write the failing verifier tests**

```ts
it("removes a flagged field even when it has support", async () => {
  const result = await verifyProgram({ ...deps, router: fakeRouter({ ok: false, problems: [{ field: "cycles[0].dates.deadline", problem: "page says 2027-01-15" }], fixes: {} }) })
  expect(result.passedFields).not.toContain("cycles[0].dates.deadline")
})

it("applies a supported fix and passes the fixed field", async () => {
  const result = await verifyProgram({ ...deps, router: fakeRouter({ ok: false, problems: [{ field: "cycles[0].dates.deadline", problem: "page says 2027-01-15" }], fixes: { "cycles[0].dates.deadline": "2027-01-15" } }) })
  expect(result.ok).toBe(true)
  expect(result.passedFields).toContain("cycles[0].dates.deadline")
})

it("excludes the research provider and never uses Groq", async () => {
  expect(verifyRoutingFor("gemini")).toEqual(["cloudflare", "openrouter", "gemini"])
  expect(verifyRoutingFor("groq")).not.toContain("groq")
})
```

- [ ] **Step 2: Run them and see them fail**

Run: `npx vitest run tests/unit/pipeline-verifier.test.ts`
Expected: FAIL because the module does not exist.

- [ ] **Step 3: Implement the verifier**

`verify-program.md` states: check each non-null structured fact against its cited page; check dates, apply URL, identity, and cross-field consistency; prose is checked for contradiction and invention against `sectionSources`; return `{ok, problems, fixes}`. `verifyProgram` chooses providers from `["cloudflare","openrouter","gemini"]`, excluding the research provider and always excluding Groq; if none are ready, it uses a different key on the research provider and sets `warning: "same-provider-key"`. It sends the draft JSON, support, source list, and excerpts (truncated to 4,000 chars each). It validates the answer with Zod. `applyVerifierFixes` writes fixes only for paths that exist and parse; `computePassedFields` starts from every non-null structured field and removes flagged fields, then adds fixed fields. A repair callback runs once; the second result is final.

- [ ] **Step 4: Run the verifier tests**

Run: `npx vitest run tests/unit/pipeline-verifier.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add scripts/pipeline/verifier.ts pipeline/prompts/verify-program.md tests/unit/pipeline-verifier.test.ts
git commit -m "feat(pipeline): verify each scholarship after research"
```

---

### Task 11: Per-scholarship commit queue

**Files:**
- Create: `scripts/pipeline/commit.ts`
- Test: `tests/unit/pipeline-commit.test.ts`

**Interfaces:**
- Consumes: `execFileSync` from `node:child_process`; `Program`.
- Produces:
  ```ts
  export interface CommitResult { sha: string | null; error: string | null }
  export interface CommitRunner { run(args: string[], cwd: string): string }
  export interface CommitQueue {
    commitScholarship(input: { programId: string; title: string; researchPath: string; statePath?: string }): Promise<CommitResult>
    commitRun(input: { runId: string; reportPath: string; statePath: string }): Promise<CommitResult>
  }
  export function createCommitQueue(options: {
    cwd: string; branch: string; push: boolean; dryRun: boolean; runner?: CommitRunner
  }): CommitQueue
  ```

- [ ] **Step 1: Write the failing commit test**

```ts
it("serializes two commits and includes the state file when asked", async () => {
  const calls: string[][] = []
  const queue = createCommitQueue({ cwd: "/repo", branch: "main", push: false, dryRun: false, runner: { run: (args) => { calls.push(args); return args[0] === "rev-parse" ? "abc123" : "" } } })
  await Promise.all([
    queue.commitScholarship({ programId: "a", title: "A", researchPath: "pipeline/research/a.json", statePath: "pipeline/state.json" }),
    queue.commitScholarship({ programId: "b", title: "B", researchPath: "pipeline/research/b.json", statePath: "pipeline/state.json" }),
  ])
  expect(calls.filter((c) => c[0] === "commit")).toHaveLength(2)
  expect(calls[0]).toContain("src/data/programs/a.json")
  expect(calls[1]).toContain("pipeline/state.json")
})

it("never commits in a dry run", async () => {
  const calls: string[][] = []
  const queue = createCommitQueue({ cwd: "/repo", branch: "main", push: false, dryRun: true, runner: { run: (args) => { calls.push(args); return "" } } })
  const result = await queue.commitScholarship({ programId: "a", title: "A", researchPath: "pipeline/research/a.json" })
  expect(result.sha).toBeNull()
  expect(calls).toHaveLength(0)
})
```

- [ ] **Step 2: Run and see it fail**

Run: `npx vitest run tests/unit/pipeline-commit.test.ts`
Expected: FAIL because the module does not exist.

- [ ] **Step 3: Implement the queue**

Chain every operation on one promise. `git add` the program, research record, and optional state; `git commit -m "data(<id>): refresh <title>"`; read the sha with `git rev-parse HEAD`. When `push`, run `git pull --rebase --autostash origin <branch>` and `git push origin HEAD:<branch>`, retrying three times with 1s/2s/4s sleeps (injectable). A failed commit returns `{sha: null, error}` and does not throw; the orchestrator reports it. `commitRun` adds the report and state with `data: run <id>`. Never runs `git` in a dry run.

- [ ] **Step 4: Run the commit tests**

Run: `npx vitest run tests/unit/pipeline-commit.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add scripts/pipeline/commit.ts tests/unit/pipeline-commit.test.ts
git commit -m "feat(pipeline): commit each completed scholarship"
```

---

### Task 12: Orchestrator, seed builder, publish lock

**Files:**
- Create: `scripts/pipeline/orchestrator.ts`
- Modify: `scripts/pipeline/run.ts` (delegate to `orchestrator.ts`; keep `runPipeline` as the public entry)
- Modify: `scripts/pipeline/publish.ts` (add `publishDraft` and `refreshProgramSources`)
- Modify: `scripts/pipeline/main.ts` (construct scheduler + orchestrator)
- Test: `tests/unit/pipeline-orchestrator.test.ts`, `tests/unit/pipeline-publish.test.ts`

**Interfaces:**
- Consumes: Tasks 5, 7, 9, 10, 11; `loadSourcesWithDiscovered`, `loadProgramsFrom`, `runDiscovery`.
- Produces:
  ```ts
  export type SeedScope = "known" | "backlog" | "all"
  export function buildSeeds(config: PipelineConfig, options: { scope: SeedScope; max: number; sourceId?: string }): ResearchSeed[]
  export function matchProgram(seed: ResearchSeed, programs: Map<string, Program>): Program | null
  export function publishDraft(input: {
    seed: ResearchSeed; draft: ProgramDraft; passedFields: string[]; sources: SourceNote[]
    existing: Program | null; config: PipelineConfig; today: string; now: Date
  }): Program
  export interface OrchestratorOptions {
    config: PipelineConfig; store: StateStore; router: Router; scheduler: RateLimitScheduler
    fetchImpl: FetchLike; now: Date; dryRun: boolean; maxItems: number; seedScope: SeedScope
    maxSeeds: number; sourceId?: string; allowLive: boolean; discovery?: boolean; forceSearch?: boolean
    commit: boolean; push: boolean; concurrency: number; runBudgetMs: number
    sleep?: (ms: number) => Promise<void>
  }
  export async function runPipeline(options: OrchestratorOptions): Promise<RunResult>
  ```

- [ ] **Step 1: Write the failing orchestrator test**

```ts
it("runs two seeds in parallel and publishes both once", async () => {
  const result = await runPipeline({ ...deps, maxItems: 2, concurrency: 2, fetchImpl: fakePages, complete: scriptedPerSeed })
  expect(result.summary.published).toEqual(["chevening-pakistan", "fulbright-pakistan"])
  expect(writeCalls.filter((p) => p.endsWith("chevening-pakistan.json"))).toHaveLength(1)
})

it("matches two seeds for the same program and takes one lock", async () => {
  const seeds = [seed("a"), seed("b")]
  const result = await runPipeline({ ...deps, seeds, concurrency: 2 })
  expect(result.summary.published).toHaveLength(1)
  expect(result.summary.skipped).toContain("duplicate-program")
})

it("does not publish when the verifier returns no passed fields", async () => {
  const result = await runPipeline({ ...deps, verify: fakeVerify({ passedFields: [] }) })
  expect(result.summary.published).toHaveLength(0)
  expect(result.summary.failed).toHaveLength(1)
})
```

- [ ] **Step 2: Run and see it fail**

Run: `npx vitest run tests/unit/pipeline-orchestrator.test.ts`
Expected: FAIL because the module does not exist.

- [ ] **Step 3: Implement the orchestrator**

`buildSeeds` reads the registry and discovered sources, includes `known` (with `programId`), `backlog` (mode `extract`, no `programId`, an official URL), or both; it also adds published programs with no registry source using `officialUrl`. It dedupes by normalized URL and `programId`. `matchProgram` matches an existing program by `officialUrl` host+path, then title/provider/country. `runPipeline` starts/resumes the run, builds the queue, starts `concurrency` workers, and for each seed: take the program lock, run `runResearchSession`, run `verifyProgram` (repair callback reruns the research session once with the problems), call `publishDraft` under the publish lock, then `commitScholarship`. A `NoCapacityError` or run-budget stop checkpoints the session and re-queues it once; a second stop leaves it `paused`. Aggregate `RunReport.sessions`. A `ProvidersExhaustedError` pauses the run only when no worker can progress. `run.ts` becomes a thin wrapper that calls this function.

- [ ] **Step 4: Run the orchestrator and publish tests**

Run: `npx vitest run tests/unit/pipeline-orchestrator.test.ts tests/unit/pipeline-publish.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add scripts tests
git commit -m "feat(pipeline): run scholarships in parallel with publish and commit locks"
```

---

### Task 13: Vision pre-processing and discovery seed mode

**Files:**
- Modify: `scripts/pipeline/extract-image.ts` (export `extractImageText`)
- Modify: `scripts/pipeline/agent/tools.ts` (image branch)
- Modify: `scripts/pipeline/orchestrator.ts` (`--discover` seed mode)
- Test: `tests/unit/pipeline-extract-image.test.ts`, `tests/unit/pipeline-agent.test.ts`, `tests/unit/pipeline-orchestrator.test.ts`

**Interfaces:**
- Consumes: `PageSnapshot.image`, `createImageProvider`/Gemini vision, `runDiscovery`.
- Produces:
  ```ts
  export async function extractImageText(input: {
    source: SourceConfig; snapshot: PageSnapshot; router: Router; promptsDir: string; today: string
  }): Promise<{ text: string; warnings: string[] }>
  // agent/tools.ts: a snapshot with `image` returns an observation whose text is `extractImageText(...).text`
  ```

- [ ] **Step 1: Write the failing tests**

```ts
it("turns an image page into text for the agent", async () => {
  const observation = await tools.fetch("https://x.org/page", "https://x.org/")
  expect(observation.text).toContain("Deadline: 15 January 2027")
})

it("does not publish an empty draft from an unreadable image", async () => {
  const result = await runResearchSession({ ...deps, fetchPage: async () => ({ ...observation, text: "" }), complete: scripted([{ notes: "", next: { action: "finish" }, draft: emptyDraft, support: [], sectionSources: {} }]) })
  expect(result.draft).toBeNull()
  expect(result.status).toBe("failed")
})

it("adds discovered candidates as seeds when discovery is enabled", () => {
  const seeds = buildSeeds(config, { scope: "all", max: 100, discovery: true, candidates: [candidate] })
  expect(seeds.some((seed) => seed.officialUrl === candidate.officialUrl)).toBe(true)
})
```

- [ ] **Step 2: Run and see them fail**

Run: `npx vitest run tests/unit/pipeline-extract-image.test.ts tests/unit/pipeline-agent.test.ts tests/unit/pipeline-orchestrator.test.ts`
Expected: FAIL on the missing image branch and seed option.

- [ ] **Step 3: Implement the image branch and discovery seed mode**

`extractImageText` uses the existing Gemini vision prompt and returns text; it no longer verifies or returns evidence. `tools.fetch` detects `snapshot.image`, calls `extractImageText` with the session router, and returns the text as the observation; a failure returns an empty observation plus a warning. `runResearchSession` refuses to finish with an empty draft (no title, no cycle, no sources) and returns `failed`. `buildSeeds` accepts `discovery?: boolean` and appends `runDiscovery` candidates with an official URL; it never runs discovery on a dry run.

- [ ] **Step 4: Run the tests**

Run: `npx vitest run tests/unit/pipeline-extract-image.test.ts tests/unit/pipeline-agent.test.ts tests/unit/pipeline-orchestrator.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add scripts tests
git commit -m "feat(pipeline): read image pages and use discovery as a seed source"
```

---

### Task 14: Session state, resume, and the freshness re-check

**Files:**
- Modify: `scripts/pipeline/types.ts` (`SessionCheckpoint`, `RunReport.sessions`)
- Modify: `scripts/pipeline/state.ts` (`sessions`, `pruneState`, `saveSession`)
- Create: `scripts/pipeline/recheck.ts`
- Modify: `scripts/pipeline/orchestrator.ts` (resume and skip)
- Modify: `scripts/pipeline/report.ts` (per-scholarship rows)
- Test: `tests/unit/pipeline-state.test.ts`, `tests/unit/pipeline-recheck.test.ts`, `tests/unit/pipeline-report.test.ts`, `tests/unit/pipeline-orchestrator.test.ts`

**Interfaces:**
- Consumes: `Program.sources`, `SessionCheckpoint`, `fetchText`.
- Produces:
  ```ts
  export interface SessionCheckpoint {
    seedId: string; programId: string | null
    status: "pending" | "researching" | "verifying" | "published" | "failed" | "paused"
    verification: "passed" | "partial" | "failed" | null; passedFields: string[]
    attempts: number; notes: string | null; sources: string[]
    sourceHashes: Record<string, string>; lastResearchedAt: string | null
    turns: number; fetches: number; searches: number; inputTokens: number; outputTokens: number
    lastError: string | null; updatedAt: string
  }
  export function saveSession(state: PipelineState, checkpoint: SessionCheckpoint): PipelineState
  export function shouldResearch(input: {
    program: Program; checkpoint: SessionCheckpoint | null; now: Date
    recheckDays: number; recheckNearDays: number; force: boolean
  }): { research: boolean; reason: string }
  ```

- [ ] **Step 1: Write the failing re-check tests**

```ts
it("skips a fresh, unchanged program", () => {
  const result = shouldResearch({ program, checkpoint: freshCheckpoint, now: new Date("2026-12-01T00:00:00Z"), recheckDays: 7, recheckNearDays: 30, force: false })
  expect(result.research).toBe(false)
})

it("re-researches when a tracked source hash changes", () => {
  const result = shouldResearch({ program, checkpoint: { ...freshCheckpoint, sourceHashes: { [url]: "old" } }, now, recheckDays: 7, recheckNearDays: 30, force: false })
  expect(result.research).toBe(true)
})

it("re-researches near a deadline even when fresh", () => {
  const result = shouldResearch({ program: nearDeadline, checkpoint: freshCheckpoint, now, recheckDays: 7, recheckNearDays: 30, force: false })
  expect(result.research).toBe(true)
})
```

- [ ] **Step 2: Run and see them fail**

Run: `npx vitest run tests/unit/pipeline-recheck.test.ts`
Expected: FAIL because the module does not exist.

- [ ] **Step 3: Implement state, resume, and re-check**

Add `sessions` to `PipelineStateSchema` with a default `{}` so old state loads. `saveSession` upserts and prunes finished sessions older than 35 days in `pruneState`. `shouldResearch` implements §16.3: fetch up to four key pages (seed, apply, deadline, one rotating source), compare hashes, check `lastResearchedAt`, and check the deadline window. The orchestrator calls it before a seed; a `published` session that passes is skipped with `reason: "fresh"`. `report.ts` adds one row per session: `programId`, `status`, `verification`, `turns`, `fetches`, `searches`, `tokens`, `keys`, `verifier`, `commit`, `error`.

- [ ] **Step 4: Run the state/report/orchestrator tests**

Run: `npx vitest run tests/unit/pipeline-state.test.ts tests/unit/pipeline-recheck.test.ts tests/unit/pipeline-report.test.ts tests/unit/pipeline-orchestrator.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add scripts tests
git commit -m "feat(pipeline): resume sessions and re-check stale scholarships"
```

---

### Task 15: CLI, wrapper, and CI single-run workflow

**Files:**
- Modify: `scripts/pipeline/main.ts` (`--seed-scope`, `--max-seeds`, `--no-commit`, `--push`, `--concurrency`, `--run-budget-ms`)
- Modify: `scripts/run-pipeline-full.sh` (same flags; default `--seed-scope known` for dry, `all` for boost; no segment loop)
- Modify: `.github/workflows/pipeline.yml` (one orchestrator; `PIPELINE_PUSH=1`; `PIPELINE_RUN_BUDGET_MS=2100000`; remove the 10-segment loop and end-of-run data commit)
- Modify: `package.json` (add `migrate:data` already in Task 1; no other new script)
- Test: `tests/unit/pipeline-cli.test.ts`; shell check `bash -n scripts/run-pipeline-full.sh`; YAML parse

**Interfaces:**
- Consumes: Task 12's `OrchestratorOptions`.
- Produces:
  ```ts
  export interface CliOptions {
    maxItems: number; sourceId?: string; dryRun: boolean; live: boolean; discovery: boolean; forceSearch: boolean
    seedScope: "known" | "backlog" | "all"; maxSeeds: number; commit: boolean; push: boolean
    concurrency: number; runBudgetMs: number
  }
  export function parseArgs(argv: string[]): CliOptions
  ```

- [ ] **Step 1: Write the failing CLI test**

```ts
it("parses the heavy-run flags", () => {
  expect(parseArgs(["--live", "--seed-scope", "all", "--max-seeds", "20", "--concurrency", "4", "--no-commit"])).toMatchObject({
    live: true, seedScope: "all", maxSeeds: 20, concurrency: 4, commit: false, push: false,
  })
})

it("rejects an unknown seed scope", () => {
  expect(() => parseArgs(["--seed-scope", "everything"])).toThrow()
})
```

- [ ] **Step 2: Run and see it fail**

Run: `npx vitest run tests/unit/pipeline-cli.test.ts`
Expected: FAIL because the flags do not exist.

- [ ] **Step 3: Implement the CLI and workflow**

`main.ts` constructs `loadConfig`, `loadLimits`, `createFileStore`/`createMemoryStore`, `new RateLimitScheduler`, `createRouter`, and `runPipeline`, passing the new options. It prints `runPipeline`'s summary and sets exit code 1 on `failed`. The wrapper passes `--seed-scope` and `--max-seeds`; a dry run defaults to `known` and 2 seeds; `--profile boost` defaults to `all`. The workflow runs one `npm run pipeline -- --live --seed-scope all --no-discovery` (or the wrapper), exports `PIPELINE_PUSH=1` and `PIPELINE_RUN_BUDGET_MS=2100000`, and removes the `for i in seq 1 10` loop and the final `git add src/data pipeline && git commit`. Keep the job `timeout-minutes: 45`. Keep the workflow disabled (`gh workflow disable`) until the first two clean runs.

- [ ] **Step 4: Verify the CLI, shell, and YAML**

Run: `npx vitest run tests/unit/pipeline-cli.test.ts && bash -n scripts/run-pipeline-full.sh && python3 -c "import yaml; yaml.safe_load(open('.github/workflows/pipeline.yml'))"`
Expected: PASS and `YAML_OK`-style no output from the parser.

- [ ] **Step 5: Commit**

```bash
git add scripts/pipeline/main.ts scripts/run-pipeline-full.sh .github/workflows/pipeline.yml tests/unit/pipeline-cli.test.ts
git commit -m "feat(ci): run one scheduler-driven orchestrator per job"
```

---

### Task 16: Documentation and policy update

**Files:**
- Modify: `AGENTS.md` §1 (replace the trust-score rules with provenance, sources, verification, deadline/Apply rules)
- Modify: `docs/design-brief.md` §4, §8, §11 (source panel, no trust panel, unchanged palette/type)
- Modify: `docs/runbook.md` (replace Trust score, Evidence gates, Rejected extractions, Warnings, old profile text with agent/verifier/scheduler/commits/resume/first run)
- Modify: `docs/superpowers/specs/2026-11-29-discovery-trust-autopublish-design.md` (Status: superseded)
- Modify: `README.md` if it mentions trust/verification
- Test: grep checks

**Interfaces:** none.

- [ ] **Step 1: Run the stale-reference check and see it fail**

Run:
```bash
grep -rn "trust score\|Trust score\|verification badge\|Verified\b" AGENTS.md docs/design-brief.md docs/runbook.md README.md
```
Expected: matches in all four files.

- [ ] **Step 2: Rewrite the policy sections**

`AGENTS.md` §1 becomes: official provenance is the gate; one page-level source list; no per-fact URL; per-scholarship verification with `passedFields`; a missing deadline says `Not listed`; Apply only for an open/upcoming cycle with a real apply URL; leads are pointers. `docs/design-brief.md` §4 says the source list is the proof, §8 drops the trust panel/verification badge, §11 keeps the palette tokens unchanged. `docs/runbook.md` documents `npm run keys -- limits`, the scheduler, the agent budgets, per-scholarship commits, resume, the first 89-seed run, and the disabled-cron rollout. The old discovery/trust design gets `Status: superseded by 2026-12-01-agentic-parallel-pipeline-design.md`.

- [ ] **Step 3: Re-run the stale-reference check**

Run:
```bash
grep -rn "trust score\|Trust score\|verification badge" AGENTS.md docs/design-brief.md docs/runbook.md README.md || true
```
Expected: no output, or only a line that explicitly says the old model is gone.

- [ ] **Step 4: Commit**

```bash
git add AGENTS.md docs README.md
git commit -m "docs: document official provenance, the agent pipeline, and the rollout"
```

---

### Task 17: Final gate, dry run, and design review

**Files:** none (verification only).

- [ ] **Step 1: Run the full local gate**

```bash
npm run check
npm run build
npm run test:e2e
git diff --check
git status --short
```

Expected: typecheck, unit tests, eval fixtures, build, and e2e pass; `test-results/` and `.env` are not staged; no secret in `git status`.

- [ ] **Step 2: Run the design screenshots**

Run: `npm run design:shots`
Expected: 360/768/1440 screenshots under `test-results/design-review/`; the listing shot shows the source panel and no trust panel.

- [ ] **Step 3: Score against the design review**

Read `docs/design-review.md` and score the changed screens (home, listing, about, leads). Fix the top three issues before continuing. The rubric must be at least 90 with zero automatic fails.

- [ ] **Step 4: Key and dry-run preflight**

With `.env` present and keys pasted:

```bash
npm run keys -- limits
npm run keys -- status
npm run keys -- check --live
./scripts/run-pipeline-full.sh --dry-run --no-checks --max-items 2
```

Expected: the effective limits table prints; every configured key is `ready` or explicitly disabled; the dry run researches two seeds, writes nothing, commits nothing, and exits 0. Inspect the dry-run log and the temporary report.

- [ ] **Step 5: Report and stop before the live run**

Do not run the heavy live run in this task. Report the gate result, the dry-run summary, and the exact command for the operator:

```bash
./scripts/run-pipeline-full.sh --profile boost --seed-scope all
```

The live run is Task 18, operator-authorized.

- [ ] **Step 6: Commit any test-only fixes**

```bash
git add tests scripts src
git commit -m "test: close the final gate for the agentic pipeline"
```

---

### Task 18: First heavy live run (operator-authorized)

**Files:** `src/data/`, `pipeline/` (generated). No code.

- [ ] **Step 1: Confirm authorization and key health**

The operator has pasted keys and run Step 4 of Task 17. Do not start if `npm run keys -- check --live` has a permanent auth failure.

- [ ] **Step 2: Run the heavy pass**

```bash
./scripts/run-pipeline-full.sh --profile boost --seed-scope all
```

- [ ] **Step 3: Review before push**

```bash
git log --oneline -20
git status --short
```

Check one `pipeline/runs/<runId>.json` and three `pipeline/research/*.json` files. Every published program has `sources`, no trust/verification fields, and a passed verifier. A `partial` program shows `Not listed` for its missing fields.

- [ ] **Step 4: Re-run the gate and push**

```bash
npm run check
npm run build
npm run test:e2e
git push origin main
```

- [ ] **Step 5: Re-enable the cron after two clean runs**

Only after the second clean live run:

```bash
gh workflow enable "Data pipeline"
```

The steady profile uses `PIPELINE_CONCURRENCY=2`, `PIPELINE_PUSH=1`, and `PIPELINE_RUN_BUDGET_MS=2100000`.

---

## Self-Review

- **Spec coverage:** every §1–§22 requirement maps to a task: sources/migration (1), UI (2), schema/publish (3), trust deletion (4), provenance (5), usage (6), scheduler (7), router (8), agent (9), verifier (10), commits (11), orchestrator (12), vision/discovery (13), state/recheck (14), CLI/CI (15), docs (16), gate/rollout (17–18).
- **Step scan:** each step names a file, a signature, a command, or an exact assertion; no `TBD` or "handle edge cases".
- **Type consistency:** `ProgramSource`, `ProgramDraft`, `SupportFact`, `ResearchSeed`, `KeyLease`, `TokenUsage`, `SessionCheckpoint`, `SeedScope`, and `CommitResult` are defined once and referenced by the same names later.
- **Review Focus:** image page (13), linked apply portal (5), mid-session 429 (8/9), duplicate program (12), moved deadline (14). Each has a named test.
- **Proportion:** the plan is about the length of the spec; code blocks are signatures and assertions, not bodies.
