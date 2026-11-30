# API Rotation and Manual Full-Run Implementation Plan

> **For agentic workers:** This repository's `AGENTS.md` §12 requires the primary agent to implement. Use `superpowers:executing-plans`; do not dispatch coding subagents. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rotate the AI and search keys safely, make one complete pipeline run practical and fast, and leave the daily run lean — with key health visible, verification batched, budgets explicit, checkpoint state bounded, body facts proven on the page, the scheduled loop no longer dropping its tail, and checks parallel.

**Architecture:** Four phases. Phase 0 settles the vendor-compliance gate and records the current inventory. Phase 1 makes each key an identifiable, classifying unit: a truncated fingerprint for secret-change detection, a permanent-disable state for dead projects, org-aware cooldowns, and a `keys` CLI. Phase 2 removes wasted model calls and closes the body-fact gap: verifier text is focused on the evidence, all facts from one extraction are verified in one call with a single-fact fallback, body blocks must quote the page or be dropped, run profiles make budgets explicit, and old state is pruned. Phase 3 adds the full-run wrapper, the parallel check script, the CI split, the workflow input, a workflow that keeps looping while pages remain, and the runbook. Phase 4 is the operator rollout: rotate, run the full pipeline, verify, commit, and return the cron to `steady`.

**Tech Stack:** TypeScript on Node 24, `tsx`, `vitest`, `zod`, Astro 7 (build unchanged), GitHub Actions, `gh` CLI. No new runtime dependency.

**Spec:** `docs/research/2026-12-01-api-rotation-primary-sources.md` (vendor facts and exact quotes) and `AGENTS.md` §1 (trust rules).

## Verified vendor facts this plan relies on

Every number below is quoted or directly read from the source in the research doc. Nothing in this plan invents a vendor quota.

| Fact | Value | Source |
| --- | --- | --- |
| Gemini rate limits are per project, not per key | "Rate limits are applied per project, not per API key." | https://ai.google.dev/gemini-api/docs/rate-limits |
| Gemini RPD reset | "Requests per day (**RPD**) quotas reset at midnight Pacific time." | same |
| Gemini free-tier RPM/RPD | The public page does not publish a general table; limits are in AI Studio. No local budget is derived from an invented number. | same |
| A new Gemini key in the same project does not fix project-level unavailability | "Creating a new API key in the same project won't resolve the error." | https://ai.google.dev/gemini-api/docs/troubleshooting |
| Groq limits are per organization | "Rate limits apply at the organization level, not individual users." | https://console.groq.com/docs/rate-limits |
| `openai/gpt-oss-120b` free table | 30 RPM / 1K RPD / 8K TPM / 200K TPD. The same page also says the table may be Developer-plan base limits; treat the numbers as the observed table, not a guarantee. | same |
| Groq `retry-after` | Only set on a 429. | same |
| Groq multiple accounts/orgs | "beyond published parameters, rate limits, or use limitations, including by registering multiple accounts or orchestrating usage between multiple organizations" is prohibited. | https://console.groq.com/docs/legal/ai-policy |
| GitHub secret updates | `PUT`/`gh secret set` on an existing name updates it (201 create, 204 update). Secrets are read when a workflow is queued. 48 KB per secret; 100 repository secrets. | https://docs.github.com/en/actions/security-for-github-actions/security-guides/using-secrets-in-github-actions |
| `gh secret set` without `--body` | Reads the value from standard input (verified with local `gh` 2.63.0 `--help`). | local `gh secret set --help` |
| Node `--env-file` | Multiple flags are allowed; later files win. Stable in Node 24. | https://nodejs.org/docs/latest-v24.x/api/cli.html#--env-filefile |
| Cloudflare Workers AI free allocation | 10,000 Neurons/day, reset at 00:00 UTC. | research doc §7 (Cloudflare pricing/docs) |
| Exa / Tavily / Brave | Exa $10/month credits and 10 QPS team-wide; Tavily 1,000 credits/month; Brave publishes no free query count. | research doc §8 |

**Consequence:** Gemini and Groq keys inside one project/org add resilience, not throughput. More capacity comes from an independent vendor (Cloudflare Workers AI) or a paid plan — never from extra accounts, projects, or organizations.

## Global Constraints

- **Trust rules are unchanged.** Only a verified, open or upcoming cycle with a real apply URL gets Apply. A provisional or unverified deadline is never rendered as a date. Leads stay pointers. `src/data/run-status.json` is flipped only by a real successful run (`setRunStatusLive`), never by hand.
- **Body facts need a quote.** A detail block must carry a verbatim `quote` from the page; a block whose quote is absent is dropped before publish. Headings are labels and carry no facts.
- **No secret material in git, state, logs, tests, or output.** State stores only a truncated SHA-256 fingerprint (`keyFingerprint`), never the key. Tests use obvious fake keys. The keys CLI never prints an `apiKey`.
- **One Groq organization.** Do not create accounts or organizations to add quota. Multiple keys in the chosen organization are allowed only for revocation resilience. Remove other organizations' keys from this repository's secrets and `.env` **before** a full run, not after.
- **Groq never verifies Groq.** `verify` routing stays `['gemini', 'cloudflare']`; batch verification uses the same routing and excludes every extraction provider.
- **State stays backwards-compatible.** New `KeyUsage` fields are optional in zod and in the type. `programId` and `cycleId` never change. A dry run must not write the real state file.
- **No new dependencies.** Use Node built-ins (`node:crypto`) and existing packages. `npm run check` is bash + background processes.
- **Local caps are labeled as local.** `dailyCallLimit` and discovery budgets are safety caps for this pipeline, not vendor quotas. Comments must say so.
- **A full run is one process.** Never run two pipeline processes against the same `pipeline/state.json`; the last writer wins. Speed comes from batching and profiles, not parallel writers.
- **Out of scope:** site-wide simple-English copy, the real footer, and any UI redesign. Those stay deferred.

## Review Focus

These are the failure modes the code must survive; each has a test in the task that owns it.

1. **A 429 on one key must not hammer or lock the wrong group.** All keys in the same organization cool together; keys in another organization stay usable; a single-key provider still records a provider cooldown. (Task 3)
2. **A dead project is not retried forever, but a transient 403 is not buried.** Suspended projects, deleted service accounts, and unavailable free tiers disable one key until its secret changes; a generic 401/403 gets a 24-hour cooldown. (Tasks 2 and 3)
3. **A secret change resets health without resetting usage.** The daily cap must not silently restart when a key is rotated; `callsByDay` survives the fingerprint reset. (Task 1)
4. **A batch verifier cannot verify by omission.** A missing id, a duplicate id, a quote absent from the page, or a disagreed result makes that fact provisional, never verified. (Task 6)
5. **Pruning cannot break resume or today's budget.** Today's call counts and the current run's items survive; only old history is dropped. (Task 9)
6. **A body block cannot claim what the page does not say.** A paragraph, list, key-value block, or table with no quote, or with a quote absent from the page, is dropped; a heading is a label and survives. (Task 7b)
7. **The scheduled loop stops on empty, not on complete.** The workflow keeps going while the run report says pages remain, and still stops on a paused run. (Task 12b)

---

## Phase 0 — Compliance gate (do this before code)

This is a decision, not a code task. Record the result in the runbook in Task 14.

- [ ] List the configured secret names only: `gh secret list`.
- [ ] Inventory the live state without printing secrets:

  ```bash
  node -e "
  const s=require('./pipeline/state.json');
  for (const [id,u] of Object.entries(s.providers)) {
    for (const [k,v] of Object.entries(u.keys||{})) {
      const org=/organization \`([^\`]+)\`/.exec(v.lastError||'')?.[1] ?? '-';
      console.log(id, k, org, v.disabledAt ?? v.cooldownUntil ?? 'ready');
    }
  }"
  ```

- [ ] Choose **one** legitimate Groq organization for this project. Prefer the organization with the most working keys. Record its name and key labels in the runbook. Keys `groq:3` and `groq:4` currently have no recorded organization; check them with `npm run keys -- check --live` after Task 4 before keeping them.
- [ ] Keep multiple keys only inside that organization. **Before any full run**, remove every other organization's `GROQ_API_KEY_*` secret from this repository and from `.env`, so the router cannot rotate across organizations. Do not delete the vendor accounts. If the chosen organization runs out of quota, the run pauses and resumes; capacity comes from Cloudflare Workers AI or a paid plan, never a second organization.
- [ ] For Gemini, replace dead labels only with keys from an **active** project. Do not create projects or accounts solely to multiply free quota. If no active project has a working key, rely on Cloudflare for verification.
- [ ] Add Cloudflare Workers AI as the independent verifier: `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, and a current text-model id in `CLOUDFLARE_MODEL`. The account's model catalog is the source of the id; there is no safe default in code.
- [ ] Record the baseline: the 2026-11-29 run used 91 Groq calls and 1 Gemini call; Gemini labels 3, 4, 5, 6, 7 are permanently failed, `gemini:2` works, and 1 and 8 are untested.

---

### Task 1: Key identity and automatic reset on secret change

**Files:**
- Modify: `scripts/pipeline/key-pool.ts`
- Modify: `scripts/pipeline/types.ts:238-249`
- Modify: `scripts/pipeline/state.ts` (schema, `setKeyDisabled`, `syncKeyFingerprints`, `keyReady`, `providerReady`)
- Modify: `scripts/pipeline/router.ts` (constructor only)
- Test: `tests/unit/pipeline-state.test.ts`, `tests/unit/pipeline-router.test.ts`

**Interfaces:**
- Consumes: `ProviderSettings`, `ProviderId`, `PipelineState`, `emptyState`.
- Produces:
  - `keyFingerprint(apiKey: string): string` — first 16 hex characters of SHA-256.
  - `setKeyDisabled(state, providerId, keyLabel, at: string, lastError: string): PipelineState`.
  - `syncKeyFingerprints(state, providers: Partial<Record<ProviderId, ProviderSettings>>): PipelineState`.
  - `KeyUsage` gains optional `fingerprint`, `orgId`, `disabledAt`, `lastFailureKind`.

- [ ] **Step 1: Write the failing state tests**

Add to `tests/unit/pipeline-state.test.ts`:

```ts
import { keyFingerprint } from '../../scripts/pipeline/key-pool'
import { setKeyDisabled, syncKeyFingerprints } from '../../scripts/pipeline/state'
import type { ProviderSettings } from '../../scripts/pipeline/types'

const DAY = '2026-11-27'

function groqSettings(secret: string): ProviderSettings {
  return {
    apiKey: secret,
    model: 'test-model',
    keys: [{ label: 'groq:1', apiKey: secret }],
  }
}

test('a changed secret clears the key cooldown but keeps its call history', () => {
  let state = emptyState()
  state = recordProviderCall(state, 'groq', DAY, 'groq:1')
  state = syncKeyFingerprints(state, { groq: groqSettings('old-secret') })
  state = setKeyCooldown(state, 'groq', 'groq:1', '2026-11-28T00:00:00.000Z', 'old key')

  state = syncKeyFingerprints(state, { groq: groqSettings('new-secret') })

  const key = state.providers.groq!.keys!['groq:1']!
  expect(key.callsByDay[DAY]).toBe(1)
  expect(key.cooldownUntil).toBeNull()
  expect(key.lastError).toBeNull()
  expect(key.fingerprint).toBe(keyFingerprint('new-secret'))
})

test('the first fingerprint is recorded without clearing an existing cooldown', () => {
  let state = emptyState()
  state = recordProviderCall(state, 'groq', DAY, 'groq:1')
  state = setKeyCooldown(state, 'groq', 'groq:1', '2026-11-28T00:00:00.000Z', 'quota')

  state = syncKeyFingerprints(state, { groq: groqSettings('old-secret') })

  const key = state.providers.groq!.keys!['groq:1']!
  expect(key.cooldownUntil).toBe('2026-11-28T00:00:00.000Z')
  expect(key.fingerprint).toBe(keyFingerprint('old-secret'))
})

test('a disabled key is not ready until its secret changes', () => {
  let state = emptyState()
  state = syncKeyFingerprints(state, {
    gemini: {
      apiKey: 'old-secret',
      model: 'test-model',
      keys: [{ label: 'gemini:3', apiKey: 'old-secret' }],
    },
  })
  state = setKeyDisabled(
    state,
    'gemini',
    'gemini:3',
    '2026-11-27T06:00:00.000Z',
    'project suspended',
  )

  expect(keyReady(state, 'gemini', 'gemini:3', new Date('2027-01-01T00:00:00.000Z'))).toBe(false)
  expect(providerReady(state, 'gemini', new Date('2027-01-01T00:00:00.000Z'))).toBe(false)

  state = syncKeyFingerprints(state, {
    gemini: {
      apiKey: 'replacement',
      model: 'test-model',
      keys: [{ label: 'gemini:3', apiKey: 'replacement' }],
    },
  })
  expect(keyReady(state, 'gemini', 'gemini:3', new Date('2027-01-01T00:00:00.000Z'))).toBe(true)
})
```

- [ ] **Step 2: Run the state tests to verify they fail**

Run: `npx vitest run tests/unit/pipeline-state.test.ts`
Expected: FAIL — `keyFingerprint`, `setKeyDisabled`, and `syncKeyFingerprints` are not exported.

Also update the existing persist test in `tests/unit/pipeline-router.test.ts`. The constructor now records the configured keys, so it writes once before the call:

```ts
test('a successful call increments the day count and persists once', async () => {
  const { router, persist, getState } = fixture()
  expect(persist).toHaveBeenCalledTimes(1) // the constructor records key identities
  persist.mockClear()

  await router.complete(REQUEST)

  expect(getState().providers.groq?.callsByDay[DAY]).toBe(1)
  expect(persist).toHaveBeenCalledTimes(1)
})
```

Expected: this test fails too until Step 3 wires the constructor.

- [ ] **Step 3: Implement the state contract**

In `scripts/pipeline/types.ts`, extend `KeyUsage`:

```ts
export type KeyFailureKind = 'quota' | 'auth-transient' | 'auth-permanent' | 'request' | 'network'

export interface KeyUsage {
  callsByDay: Record<string, number>
  cooldownUntil: string | null
  lastError: string | null
  fingerprint?: string | null
  orgId?: string | null
  disabledAt?: string | null
  lastFailureKind?: KeyFailureKind | null
}
```

In `scripts/pipeline/key-pool.ts`:

```ts
import { createHash } from 'node:crypto'

/** A stable, non-reversible identity for a key. Never store the key itself. */
export function keyFingerprint(apiKey: string): string {
  return createHash('sha256').update(apiKey).digest('hex').slice(0, 16)
}
```

In `scripts/pipeline/state.ts`, add the optional fields to `KeyUsageSchema` with `.optional()`, then add:

```ts
export function setKeyDisabled(
  state: PipelineState,
  providerId: ProviderId,
  keyLabel: string,
  at: string,
  lastError: string,
): PipelineState

export function syncKeyFingerprints(
  state: PipelineState,
  providers: Partial<Record<ProviderId, ProviderSettings>>,
): PipelineState
```

Rules:
- `setKeyDisabled` keeps `callsByDay` and `fingerprint`, sets `disabledAt`, `cooldownUntil: null`, `lastFailureKind: 'auth-permanent'`, `lastError`.
- `syncKeyFingerprints` creates a `KeyUsage` entry for a configured key that has no entry yet, storing its fingerprint with neutral health (`cooldownUntil: null`, `lastError: null`). For an existing entry whose stored fingerprint is absent (state written before this feature), it records the fingerprint and preserves the cooldown/error. When the stored fingerprint differs, it records the new fingerprint and clears `cooldownUntil`, `disabledAt`, `lastError`, and `lastFailureKind`, while keeping `callsByDay`. When it matches, it changes nothing. If nothing changed, it returns the same state object.
- `keyReady` returns false immediately when `disabledAt` is set.
- `providerReady` returns false when `usage.keys` is non-empty and no key is ready.

In `scripts/pipeline/router.ts`, call the sync before building the pools, and write only when it changed something:

```ts
const current = store.get()
const synced = syncKeyFingerprints(current, config.providers)
if (synced !== current) store.set(synced)
```

Creating entries at construction changes state once, which is why the persist test above now expects a constructor write plus one write per call. A dry run uses a memory store, so construction never touches the real state file.

- [ ] **Step 4: Run the state and router tests**

Run: `npx vitest run tests/unit/pipeline-state.test.ts tests/unit/pipeline-router.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add scripts/pipeline/key-pool.ts scripts/pipeline/types.ts scripts/pipeline/state.ts scripts/pipeline/router.ts tests/unit/pipeline-state.test.ts tests/unit/pipeline-router.test.ts
git commit -m "feat(pipeline): identify keys and reset health when a secret changes"
```

---

### Task 2: Failure classifier

**Files:**
- Create: `scripts/pipeline/failure.ts`
- Test: `tests/unit/pipeline-failure.test.ts`

**Interfaces:**
- Consumes: `ProviderQuotaError`, `ProviderAuthError`, `ProviderRequestError`, `parseRetryHint` from `./http`; `KeyFailureKind` from `./types`.
- Produces:
  - `type FailureKind = KeyFailureKind`
  - `interface FailureClassification { kind: FailureKind; cooldownMs: number | null; retryAfterMs: number | null; orgId: string | null }`
  - `parseOrgId(message: string | null): string | null`
  - `classifyFailure(err: unknown): FailureClassification`

- [ ] **Step 1: Write the failing classifier tests**

Create `tests/unit/pipeline-failure.test.ts`:

```ts
import { expect, test } from 'vitest'
import { classifyFailure, parseOrgId } from '../../scripts/pipeline/failure'
import { ProviderAuthError, ProviderQuotaError, ProviderRequestError } from '../../scripts/pipeline/http'

const GROQ_429 =
  'Rate limit reached for model `openai/gpt-oss-120b` in organization `org_01abc` ' +
  'on tokens per minute (TPM): Limit 8000, Used 7990, Requested 200. ' +
  'Please try again in 1.5s.'

test('a Groq 429 names the organization and keeps its retry hint', () => {
  expect(classifyFailure(new ProviderQuotaError(GROQ_429))).toEqual({
    kind: 'quota',
    cooldownMs: 1500,
    retryAfterMs: 1500,
    orgId: 'org_01abc',
  })
})

test('an explicit retry-after wins over the message hint', () => {
  const result = classifyFailure(new ProviderQuotaError(GROQ_429, 60_000))
  expect(result.retryAfterMs).toBe(60_000)
  expect(result.cooldownMs).toBe(60_000)
})

test('a suspended Gemini project is a permanent key failure', () => {
  const error = new ProviderAuthError(
    "Permission denied: Consumer 'projects/955054200288' has been suspended.",
  )
  expect(classifyFailure(error)).toMatchObject({ kind: 'auth-permanent', cooldownMs: null })
})

test('a deleted service account is a permanent key failure', () => {
  const error = new ProviderAuthError(
    'The bound service account is deleted or disabled. The service account bound to the API key must be active.',
  )
  expect(classifyFailure(error).kind).toBe('auth-permanent')
})

test('a project without the free tier is a permanent key failure', () => {
  const error = new ProviderAuthError(
    'The Gemini API free tier is not available for this project. To use the Gemini API, please set up billing.',
  )
  expect(classifyFailure(error).kind).toBe('auth-permanent')
})

test('a generic 403 is a 24-hour transient cooldown, not a permanent disable', () => {
  expect(classifyFailure(new ProviderAuthError('Forbidden'))).toEqual({
    kind: 'auth-transient',
    cooldownMs: 24 * 60 * 60_000,
    retryAfterMs: null,
    orgId: null,
  })
})

test('a server error is a request failure with no cooldown', () => {
  expect(classifyFailure(new ProviderRequestError('server exploded', 500))).toEqual({
    kind: 'request',
    cooldownMs: null,
    retryAfterMs: null,
    orgId: null,
  })
})

test('an unknown transport error is a network failure with no cooldown', () => {
  expect(classifyFailure(new Error('fetch failed')).kind).toBe('network')
})

test('parseOrgId reads the observed Groq form and leaves other messages alone', () => {
  expect(parseOrgId(GROQ_429)).toBe('org_01abc')
  expect(parseOrgId('Rate limit reached for organization "org_02xyz"')).toBe('org_02xyz')
  expect(parseOrgId('no organization here')).toBeNull()
  expect(parseOrgId(null)).toBeNull()
})
```

- [ ] **Step 2: Run the classifier tests to verify they fail**

Run: `npx vitest run tests/unit/pipeline-failure.test.ts`
Expected: FAIL — `scripts/pipeline/failure.ts` does not exist.

- [ ] **Step 3: Implement `classifyFailure` and `parseOrgId`**

In `scripts/pipeline/failure.ts`:

```ts
export const QUOTA_COOLDOWN_MS = 15 * 60_000
export const AUTH_COOLDOWN_MS = 24 * 60 * 60_000

export const PERMANENT_AUTH_PATTERNS = [
  /Consumer 'projects\/\d+' has been suspended/i,
  /bound service account is deleted or disabled/i,
  /free tier is not available for this project/i,
  /API key not valid|API_KEY_INVALID|invalid api key/i,
]
```

`parseOrgId` tries `` /organization\s+`([^`]+)`/i `` then `/organization\s+["']?(org_[a-z0-9]+)["']?/i`, returning the first match or `null`.

`classifyFailure` order:
1. Permanent-auth patterns in the message (any error class) → `auth-permanent`, `cooldownMs: null`.
2. `ProviderQuotaError` → `quota`; `retryAfterMs = error.retryAfterMs ?? parseRetryHint(error.message)`; `cooldownMs = retryAfterMs ?? QUOTA_COOLDOWN_MS`; `orgId = parseOrgId(message)`.
3. `ProviderAuthError` → `auth-transient`, `AUTH_COOLDOWN_MS`.
4. `ProviderRequestError` → `request`, `cooldownMs: null`.
5. Anything else → `network`, `cooldownMs: null`.

- [ ] **Step 4: Run the classifier tests**

Run: `npx vitest run tests/unit/pipeline-failure.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add scripts/pipeline/failure.ts tests/unit/pipeline-failure.test.ts
git commit -m "feat(pipeline): classify provider failures by kind and organization"
```

---

### Task 3: Organization-aware cooldowns and permanent disable

**Files:**
- Modify: `scripts/pipeline/state.ts` (`applyKeyFailure`, `coolKeyGroup`)
- Modify: `scripts/pipeline/router.ts`
- Test: `tests/unit/pipeline-router.test.ts`

**Interfaces:**
- Consumes: `FailureClassification`, `classifyFailure` from Task 2; `setKeyDisabled` from Task 1.
- Produces:
  - `applyKeyFailure(state, providerId, keyLabel, failure: FailureClassification, at: Date, lastError: string): PipelineState`
  - `coolKeyGroup(state, providerId, orgId: string, until: string, lastError: string): PipelineState`

- [ ] **Step 1: Write the failing router tests**

Add to `tests/unit/pipeline-router.test.ts`:

```ts
function withOrgIds(state: PipelineState): PipelineState {
  const empty = { callsByDay: {}, cooldownUntil: null, lastError: null }
  return {
    ...state,
    providers: {
      ...state.providers,
      groq: {
        ...(state.providers.groq ?? empty),
        keys: {
          'groq:1': { ...empty, orgId: 'org_a' },
          'groq:2': { ...empty, orgId: 'org_a' },
          'groq:3': { ...empty, orgId: 'org_b' },
        },
      },
    },
  }
}

test('a quota error cools the whole organization but not another organization', async () => {
  const config = loadConfig(
    { GROQ_API_KEY_1: 'a', GROQ_API_KEY_2: 'b', GROQ_API_KEY_3: 'c' },
    '/srv/app',
  )
  const base = createMemoryStore(withOrgIds(emptyState()))
  let calls = 0
  const fetchImpl = vi.fn<FetchLike>(async () => {
    calls += 1
    if (calls === 1) {
      return jsonResponse(
        {
          error: {
            message:
              'Rate limit reached for model `openai/gpt-oss-120b` in organization `org_a`. ' +
              'Please try again in 60s.',
          },
        },
        429,
      )
    }
    return groqAnswer('from groq')
  })
  const router = createRouter({
    config,
    store: base,
    fetchImpl,
    now: () => NOW,
    sleep: async () => {},
  })

  const response = await router.complete(REQUEST)
  const keys = base.get().providers.groq!.keys!

  expect(response.keyLabel).toBe('groq:3')
  expect(keys['groq:1']!.cooldownUntil).toBe('2026-11-27T06:01:00.000Z')
  expect(keys['groq:2']!.cooldownUntil).toBe('2026-11-27T06:01:00.000Z')
  expect(keys['groq:3']!.cooldownUntil).toBeNull()
})

test('a suspended project disables only its key', async () => {
  const config = loadConfig(
    { GEMINI_API_KEY_1: 'one', GEMINI_API_KEY_2: 'two' },
    '/srv/app',
  )
  const base = createMemoryStore(emptyState())
  let calls = 0
  const fetchImpl = vi.fn<FetchLike>(async () => {
    calls += 1
    if (calls === 1) {
      return jsonResponse(
        {
          error: {
            message: "Permission denied: Consumer 'projects/955054200288' has been suspended.",
          },
        },
        403,
      )
    }
    return geminiAnswer('from gemini')
  })
  const router = createRouter({
    config,
    store: base,
    fetchImpl,
    now: () => NOW,
    sleep: async () => {},
  })

  const response = await router.complete({ ...REQUEST, task: 'verify' })
  const keys = base.get().providers.gemini!.keys!

  expect(response.keyLabel).toBe('gemini:2')
  expect(keys['gemini:1']!.disabledAt).toBe(NOW.toISOString())
  expect(keys['gemini:2']!.disabledAt ?? null).toBeNull()
})

test('a generic 403 cools a key for 24 hours without disabling it', async () => {
  const config = loadConfig(
    { GEMINI_API_KEY_1: 'one', GEMINI_API_KEY_2: 'two' },
    '/srv/app',
  )
  const base = createMemoryStore(emptyState())
  let calls = 0
  const fetchImpl = vi.fn<FetchLike>(async () => {
    calls += 1
    if (calls === 1) return jsonResponse({ error: { message: 'Forbidden' } }, 403)
    return geminiAnswer('from gemini')
  })
  const router = createRouter({
    config,
    store: base,
    fetchImpl,
    now: () => NOW,
    sleep: async () => {},
  })

  await router.complete({ ...REQUEST, task: 'verify' })
  const key = base.get().providers.gemini!.keys!['gemini:1']!

  expect(key.cooldownUntil).toBe('2026-11-28T06:00:00.000Z')
  expect(key.disabledAt ?? null).toBeNull()
})
```

- [ ] **Step 2: Run the router tests to verify they fail**

Run: `npx vitest run tests/unit/pipeline-router.test.ts`
Expected: FAIL — the same-organization key is not cooled and a suspended key is only cooled for 24 hours.

- [ ] **Step 3: Implement the shared failure writes**

In `scripts/pipeline/state.ts`:

```ts
export function applyKeyFailure(
  state: PipelineState,
  providerId: ProviderId,
  keyLabel: string,
  failure: FailureClassification,
  at: Date,
  lastError: string,
): PipelineState

export function coolKeyGroup(
  state: PipelineState,
  providerId: ProviderId,
  orgId: string,
  until: string,
  lastError: string,
): PipelineState
```

Rules:
- `auth-permanent` calls `setKeyDisabled(state, providerId, keyLabel, at.toISOString(), lastError)`.
- Any kind with `cooldownMs !== null` sets `cooldownUntil = new Date(at.getTime() + cooldownMs).toISOString()` and `lastFailureKind`; other kinds only record `lastError`/`lastFailureKind`.
- If `failure.orgId` is non-null, write it to the key.
- `coolKeyGroup` sets `cooldownUntil`, `lastFailureKind: 'quota'`, and `lastError` on every key with the same `orgId`; it never sets `disabledAt`.

Router changes:
- Replace every direct `ProviderQuotaError` / `ProviderAuthError` branch with `classifyFailure(err)`.
- Compute `const until = failure.cooldownMs === null ? null : new Date(date.getTime() + failure.cooldownMs).toISOString()` once. Call `applyKeyFailure(..., err.message)` for the failing key. For a quota failure with `orgId` and a non-null `until`, call `coolKeyGroup(..., until, err.message)`. The order matters: `applyKeyFailure` writes `failure.orgId` onto the failing key first, so the group cooling includes that key.
- Keep the existing inline retry only when `failure.retryAfterMs` is at most 30s.
- For a single-key pool, also call `setProviderCooldown` with that `until` when it is non-null, so the existing single-key behaviour (and test) stays intact. For a multi-key pool, never promote one key's failure to the provider.
- The outer loop still tries the next key or provider after a failure. A key cooled by its group is skipped by the existing `keyReady` check.

- [ ] **Step 4: Run the router and state tests**

Run: `npx vitest run tests/unit/pipeline-router.test.ts tests/unit/pipeline-state.test.ts`
Expected: PASS, including the existing single-key 429 test.

- [ ] **Step 5: Commit**

```bash
git add scripts/pipeline/state.ts scripts/pipeline/router.ts tests/unit/pipeline-router.test.ts
git commit -m "feat(pipeline): cool keys per organization and disable dead projects"
```

---

### Task 4: `npm run keys` status, check, and reset

**Files:**
- Create: `scripts/pipeline/keys.ts`
- Modify: `package.json` (add `"keys": "tsx --env-file=.env scripts/pipeline/keys.ts"`)
- Test: `tests/unit/pipeline-keys.test.ts`

**Interfaces:**
- Consumes: `loadConfig`, `createFileStore`/`createMemoryStore`, `createProvider`, `classifyFailure`, `applyKeyFailure`, `coolKeyGroup`, `recordProviderCall`, `todayInPakistan`.
- Produces:
  - `type KeysCommand = { command: 'status'; json: boolean } | { command: 'check'; live: boolean; json: boolean } | { command: 'reset'; label: string }`
  - `parseKeysArgs(argv: string[]): KeysCommand`
  - `interface KeyStatusRow { provider: ProviderId; label: string; fingerprint: string | null; orgId: string | null; callsToday: number; cooldownUntil: string | null; disabledAt: string | null; lastError: string | null; configured: boolean }`
  - `interface KeysCliDeps { store?: StateStore; fetchImpl?: FetchLike; write?: (line: string) => void; now?: () => Date }`
  - `formatKeyStatus(rows: KeyStatusRow[]): string`
  - `runKeysCli(argv: string[], env: NodeJS.ProcessEnv, deps?: KeysCliDeps): Promise<number>`

- [ ] **Step 1: Write the failing CLI tests**

Create `tests/unit/pipeline-keys.test.ts` with fake fetch responses (reuse the `jsonResponse`/`groqAnswer` shape from `pipeline-router.test.ts`). Start the file with:

```ts
import { expect, test, vi } from 'vitest'
import { runKeysCli } from '../../scripts/pipeline/keys'
import { emptyState, createMemoryStore, setKeyDisabled } from '../../scripts/pipeline/state'
import type { FetchLike } from '../../scripts/pipeline/http'

const NOW = new Date('2026-11-27T06:00:00.000Z')
const DAY = '2026-11-27'

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}
```

Required assertions:

```ts
test('status never prints a configured secret', async () => {
  const lines: string[] = []
  const code = await runKeysCli(['status'], { GROQ_API_KEY_1: 'gsk_secret_value' }, {
    store: createMemoryStore(emptyState()),
    write: (line) => lines.push(line),
    now: () => NOW,
  })
  expect(code).toBe(0)
  expect(lines.join('\n')).not.toContain('gsk_secret_value')
  expect(lines.join('\n')).toContain('groq:1')
})

test('check refuses to spend a call without --live', async () => {
  const fetchImpl = vi.fn<FetchLike>()
  const code = await runKeysCli(['check'], { GROQ_API_KEY_1: 'gsk_secret_value' }, {
    store: createMemoryStore(emptyState()),
    fetchImpl,
    write: () => {},
    now: () => NOW,
  })
  expect(code).toBe(2)
  expect(fetchImpl).not.toHaveBeenCalled()
})

test('check records a successful key and a quota failure with its organization', async () => {
  const store = createMemoryStore(emptyState())
  let calls = 0
  const fetchImpl = vi.fn<FetchLike>(async () => {
    calls += 1
    if (calls === 1) {
      return jsonResponse(
        {
          error: {
            message:
              'Rate limit reached for organization `org_a`. Please try again in 30s.',
          },
        },
        429,
      )
    }
    return jsonResponse({ choices: [{ message: { content: '{"ok":true}' } }] })
  })

  const code = await runKeysCli(['check', '--live'], {
    GROQ_API_KEY_1: 'one',
    GROQ_API_KEY_2: 'two',
  }, { store, fetchImpl, write: () => {}, now: () => NOW })

  expect(code).toBe(0)
  const keys = store.get().providers.groq!.keys!
  expect(keys['groq:1']!.cooldownUntil).toBe('2026-11-27T06:00:30.000Z')
  expect(keys['groq:1']!.orgId).toBe('org_a')
  expect(keys['groq:1']!.callsByDay[DAY] ?? 0).toBe(0)
  expect(keys['groq:2']!.callsByDay[DAY]).toBe(1)
})

test('reset clears a disabled key', async () => {
  let state = emptyState()
  state = setKeyDisabled(state, 'gemini', 'gemini:3', NOW.toISOString(), 'suspended')
  const store = createMemoryStore(state)
  const code = await runKeysCli(['reset', 'gemini:3'], {}, {
    store,
    write: () => {},
    now: () => NOW,
  })
  expect(code).toBe(0)
  expect(store.get().providers.gemini!.keys!['gemini:3']!.disabledAt ?? null).toBeNull()
})
```

Also add a `parseKeysArgs` test for `['status', '--json']`, `['check', '--live']`, `['reset', 'gemini:3']`, and an unknown flag (throws or returns exit 2).

- [ ] **Step 2: Run the CLI tests to verify they fail**

Run: `npx vitest run tests/unit/pipeline-keys.test.ts`
Expected: FAIL — `scripts/pipeline/keys.ts` does not exist.

- [ ] **Step 3: Implement the CLI**

`status`:
- Load config from `env`.
- Read the store (file by default; a dry-run-like memory store in tests).
- Format the result of `syncKeyFingerprints(store.get(), config.providers)` in memory, without saving it; a secret that was just changed then shows reset health.
- One row per configured key plus one row per state key that is no longer configured (`configured: false`).
- `callsToday = todayInPakistan(now())`; never print `apiKey`.
- `--json` prints an array of rows; otherwise a fixed-width text table.

`check`:
- Requires `--live`; otherwise print `Pass --live to make one small API call per configured key.` and return 2.
- Save `syncKeyFingerprints(store.get(), config.providers)` before probing, so a rotated secret starts clean.
- For each configured key, call `createProvider(id, { ...settings, apiKey: key.apiKey }, fetchImpl).complete(PROBE, AbortSignal.timeout(20_000))` with:
  ```ts
  const PROBE: AiRequest = {
    task: 'extract',
    system: 'Return JSON only.',
    user: '{"ok":true}',
    temperature: 0,
    maxOutputTokens: 16,
  }
  ```
- On success, `recordProviderCall(store.get(), id, today, label)` and print `PASS`.
- On failure, `classifyFailure(err)`, `applyKeyFailure(..., err.message)`, and for quota with an org id call `coolKeyGroup(...)`. Print `FAIL <kind> <org> <retryAfterMs>`.
- Save the store after each key so an interrupted check keeps its state.
- Return 1 if any key is `auth-permanent`; otherwise 0.

`reset <label>`:
- Resolve the provider from the label prefix (`label.split(':')[0]`).
- Clear `cooldownUntil`, `disabledAt`, `lastError`, `lastFailureKind` for that key and save.
- Return 2 when the label is unknown.

CLI entry point mirrors `main.ts`:

```ts
const invokedDirectly =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href
if (invokedDirectly) {
  runKeysCli(process.argv.slice(2), process.env)
    .then((code) => { process.exitCode = code })
    .catch((err) => { console.error(err instanceof Error ? err.message : err); process.exitCode = 2 })
}
```

- [ ] **Step 4: Run the CLI tests**

Run: `npx vitest run tests/unit/pipeline-keys.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add scripts/pipeline/keys.ts tests/unit/pipeline-keys.test.ts package.json
git commit -m "feat(pipeline): add key status, check, and reset commands"
```

---

### Task 5: Focus the verifier on the evidence

**Files:**
- Modify: `scripts/pipeline/text.ts`
- Modify: `scripts/pipeline/verify.ts` (`buildVerifyRequest`)
- Test: `tests/unit/pipeline-text.test.ts`

**Interfaces:**
- Produces: `buildVerifierExcerpt(text: string, quotes: string[], maxChars = 40_000, contextChars = 2_000): string`
- Consumes later: `buildBatchVerifyRequest` in Task 6.

- [ ] **Step 1: Write the failing excerpt tests**

Add to `tests/unit/pipeline-text.test.ts`:

```ts
import { buildVerifierExcerpt } from '../../scripts/pipeline/text'

test('the verifier excerpt keeps a quote near the end of a long page', () => {
  const quote = 'Applications close on 3 November 2027.'
  const text = 'a'.repeat(50_000) + ` ${quote} ` + 'b'.repeat(10_000)

  const excerpt = buildVerifierExcerpt(text, [quote])

  expect(excerpt).toContain(quote)
  expect(excerpt.length).toBeLessThanOrEqual(40_000)
})

test('the verifier excerpt keeps two separated quotes when both windows fit', () => {
  const first = 'Applications open on 1 August 2027.'
  const second = 'Applications close on 3 November 2027.'
  const text = `${first}${'x'.repeat(30_000)}${second}`

  const excerpt = buildVerifierExcerpt(text, [first, second])

  expect(excerpt).toContain(first)
  expect(excerpt).toContain(second)
})

test('the verifier excerpt falls back to the head when the quote is absent', () => {
  const text = 'y'.repeat(50_000)
  expect(buildVerifierExcerpt(text, ['not on the page'])).toBe(text.slice(0, 40_000))
})
```

- [ ] **Step 2: Run the excerpt tests to verify they fail**

Run: `npx vitest run tests/unit/pipeline-text.test.ts`
Expected: FAIL — `buildVerifierExcerpt` is not exported.

- [ ] **Step 3: Implement the excerpt builder**

In `scripts/pipeline/text.ts`, find each quote with a case-insensitive raw search; when that fails, use the normalized form from `quoteAppearsIn` only to decide inclusion, not to rewrite the excerpt. Build `[start - contextChars, end + contextChars]` intervals, clamp them to the text, sort, merge overlapping intervals, and concatenate slices until `maxChars`. If no quote is found, return `text.slice(0, maxChars)`. Do not invent text; the verifier still checks every quote against the full snapshot.

Then change `verify.ts`:

```ts
pageText: buildVerifierExcerpt(snapshot.text, [fact.quote]),
```

and delete the now-unused `PAGE_LIMIT`.

- [ ] **Step 4: Run the text and verify tests**

Run: `npx vitest run tests/unit/pipeline-text.test.ts tests/unit/pipeline-verify.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add scripts/pipeline/text.ts scripts/pipeline/verify.ts tests/unit/pipeline-text.test.ts
git commit -m "perf(pipeline): send the verifier the evidence, not the first 40k characters"
```

---

### Task 6: Batch verification with a single-fact fallback

**Files:**
- Create: `scripts/pipeline/verify-batch.ts`
- Create: `pipeline/prompts/verify-batch.md`
- Modify: `scripts/pipeline/verify.ts` (export `precheckFact` and `finalizeVerification`)
- Test: `tests/unit/pipeline-verify-batch.test.ts`

**Interfaces:**
- Consumes: `precheckFact`, `finalizeVerification`, `VerifiableFact`, `VerifyResult`, `VerifyOptions` from `./verify`; `buildVerifierExcerpt` from `./text`; `Router`, `PageSnapshot`, `AiRequest`, `ProviderId` from `./types`.
- Produces:
  - `interface VerifyFactInput { id: string; fact: VerifiableFact }`
  - `buildBatchVerifyRequest(facts: VerifyFactInput[], snapshot: PageSnapshot, promptsDir: string): AiRequest`
  - `parseBatchVerification(text: string, expectedIds: string[]): Map<string, { agreed: boolean; quote: string | null; reason: string }>`
  - `verifyFacts(router, facts, snapshot, extractorProviders, promptsDir, options?): Promise<Map<string, VerifyResult>>`

- [ ] **Step 1: Write the failing batch tests**

Create `tests/unit/pipeline-verify-batch.test.ts`. Copy the `DEADLINE_FACT` and `SNAPSHOT` fixtures from `tests/unit/pipeline-verify.test.ts` (do not import a test file). Add a second fact for the apply link and define the answer helper:

```ts
import path from 'node:path'
import { expect, test, vi } from 'vitest'
import { verifyFacts, parseBatchVerification } from '../../scripts/pipeline/verify-batch'
import { VerificationParseError, type VerifiableFact } from '../../scripts/pipeline/verify'
import type { FetchLike } from '../../scripts/pipeline/http'
import type { AiRequest, PageSnapshot, Router } from '../../scripts/pipeline/types'

const PROMPTS_DIR = path.resolve('pipeline/prompts')
const fakeFetchOk: FetchLike = async () => new Response(null, { status: 200 })

const APPLY_FACT: VerifiableFact = {
  field: 'applyUrl',
  value: 'https://www.chevening.org/scholarships/apply/',
  quote: 'Apply at https://www.chevening.org/scholarships/apply/',
  sourceUrl: 'https://www.chevening.org/scholarships/',
}

function routerAnswering(body: unknown): Router {
  return {
    available: () => ['gemini'],
    complete: async () => ({
      text: JSON.stringify(body),
      providerId: 'gemini' as const,
      model: 'test-model',
    }),
  }
}
```

Required assertions:

```ts
test('two facts produce one verifier call and two verified results', async () => {
  const complete = vi.fn(async (request: AiRequest) => ({
    text: JSON.stringify({
      results: [
        { id: 'deadline-0', agreed: true, quote: 'close on 3 November 2027', reason: 'stated' },
        { id: 'applyUrl-0', agreed: true, quote: 'Apply at https://www.chevening.org/scholarships/apply/', reason: 'linked' },
      ],
    }),
    providerId: 'gemini' as const,
    model: 'test-model',
  }))
  const router: Router = { available: () => ['gemini'], complete }

  const results = await verifyFacts(
    router,
    [
      { id: 'deadline-0', fact: DEADLINE_FACT },
      { id: 'applyUrl-0', fact: APPLY_FACT },
    ],
    SNAPSHOT,
    ['groq'],
    PROMPTS_DIR,
    { today: '2026-11-30', officialHosts: ['www.chevening.org'], fetchImpl: fakeFetchOk },
  )

  expect(complete).toHaveBeenCalledTimes(1)
  expect(results.get('deadline-0')?.status).toBe('verified')
  expect(results.get('applyUrl-0')?.status).toBe('verified')
})

test('a missing id is provisional even when the other facts are verified', async () => {
  const router = routerAnswering({ results: [
    { id: 'deadline-0', agreed: true, quote: 'close on 3 November 2027', reason: 'stated' },
  ] })

  const results = await verifyFacts(
    router,
    [
      { id: 'deadline-0', fact: DEADLINE_FACT },
      { id: 'applyUrl-0', fact: APPLY_FACT },
    ],
    SNAPSHOT,
    ['groq'],
    PROMPTS_DIR,
    { today: '2026-11-30', officialHosts: ['www.chevening.org'], fetchImpl: fakeFetchOk },
  )

  expect(results.get('deadline-0')?.status).toBe('verified')
  expect(results.get('applyUrl-0')).toMatchObject({
    status: 'provisional',
    reason: expect.stringContaining('did not return'),
  })
})

test('malformed batch JSON falls back to one call per fact', async () => {
  let calls = 0
  const complete = vi.fn(async () => {
    calls += 1
    if (calls === 1) return { text: 'not json', providerId: 'gemini' as const, model: 'm' }
    return {
      text: JSON.stringify({ agreed: true, quote: 'close on 3 November 2027', reason: 'stated' }),
      providerId: 'gemini' as const,
      model: 'm',
    }
  })
  const router: Router = { available: () => ['gemini'], complete }

  const results = await verifyFacts(
    router,
    [{ id: 'deadline-0', fact: DEADLINE_FACT }],
    SNAPSHOT,
    ['groq'],
    PROMPTS_DIR,
  )

  expect(complete).toHaveBeenCalledTimes(2)
  expect(results.get('deadline-0')?.status).toBe('verified')
})

test('a duplicate id is a parse error, so the safe fallback runs', () => {
  expect(() =>
    parseBatchVerification(
      JSON.stringify({ results: [
        { id: 'a', agreed: true, quote: 'q', reason: 'r' },
        { id: 'a', agreed: true, quote: 'q', reason: 'r' },
      ] }),
      ['a'],
    ),
  ).toThrow(VerificationParseError)
})
```

- [ ] **Step 2: Run the batch tests to verify they fail**

Run: `npx vitest run tests/unit/pipeline-verify-batch.test.ts`
Expected: FAIL — `verify-batch.ts` does not exist.

- [ ] **Step 3: Implement the shared verifier helpers and the batch module**

In `verify.ts`, extract the deterministic part of `verifyFact`:

```ts
export async function precheckFact(
  fact: VerifiableFact,
  snapshot: PageSnapshot,
  options: VerifyOptions = {},
): Promise<VerifyResult | null>
```

It returns a provisional result for a quote not in the text, a date the quote does not support, an implausible deadline, an unofficial apply host, or a failed apply URL check; it returns `null` when the fact is ready for the model. `verifyFact` calls it, then sends the model request and calls:

```ts
export function finalizeVerification(
  fact: VerifiableFact,
  verification: { agreed: boolean; quote: string | null; reason: string },
  snapshot: PageSnapshot,
): VerifyResult
```

`finalizeVerification` applies the existing post-model checks (disagreement, verifier quote absent, date support, apply URL present in the quote) and returns verified only when all pass.

Create `pipeline/prompts/verify-batch.md`:

````markdown
# Verify a batch of extracted facts against one official page

You are the second reader. Another model extracted facts from the page below.
Decide whether the page supports each exact value.

## Rules

- Use only the page text below. Do not use outside knowledge.
- Return one result for every id in the facts list. Never omit an id.
- `agreed` is true only when the page states the exact value, not a similar one.
- For a date, the page must state the same day, month, and year.
- For an apply URL, the page must show that exact link.
- `quote` must be an exact sentence from the page that supports the value.
  Copy it word for word. If nothing supports the value, return `null`.
- Return JSON only. No markdown fences, no commentary, no extra keys.

## JSON shape

```json
{ "results": [ { "id": "deadline-0", "agreed": true, "quote": "Applications close on 3 November 2027.", "reason": "The page states the deadline." } ] }
```

## Facts

{{facts}}

## Page text

{{pageText}}
````

`buildBatchVerifyRequest` renders `facts` as one JSON object per line:

```json
{"id":"deadline-0","field":"deadline","value":"2027-12-01","quote":"close on 1 December 2027","sourceUrl":"https://example.org/"}
```

and uses `buildVerifierExcerpt(snapshot.text, facts.map((item) => item.fact.quote))`. Task `verify`, temperature 0, `maxOutputTokens: 2048`.

`parseBatchVerification` uses a strict zod schema for `{ results: [...] }`; reject duplicate ids and drop ids that are not in `expectedIds`. Return a `Map`.

`verifyFacts`:
1. Reject duplicate input ids.
2. Run `precheckFact` for each fact; record provisional failures.
3. If nothing is eligible, return.
4. If `router.available('verify', excluded).length === 0`, return provisional `"No second provider is available to verify this fact"` for every eligible fact.
5. Call the batch once. On a transport or parse error, fall back to `verifyFact` for each eligible fact, sequentially.
6. For each expected id: missing → provisional `"The verifier did not return a decision for this fact"`; otherwise `finalizeVerification`.
7. Extra ids in the response are ignored; they cannot verify anything.

- [ ] **Step 4: Run the batch and verify tests**

Run: `npx vitest run tests/unit/pipeline-verify-batch.test.ts tests/unit/pipeline-verify.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add scripts/pipeline/verify-batch.ts pipeline/prompts/verify-batch.md scripts/pipeline/verify.ts tests/unit/pipeline-verify-batch.test.ts
git commit -m "perf(pipeline): verify all facts from one extraction in one call"
```

---

### Task 7: Wire batch verification into an extraction

**Files:**
- Modify: `scripts/pipeline/verify-extraction.ts:48-142`
- Test: `tests/unit/pipeline-verify-extraction.test.ts` (new)
- Test: `tests/unit/pipeline-run.test.ts` (fake router batch branch)

**Interfaces:**
- Consumes: `verifyFacts`, `VerifyFactInput` from Task 6.
- Produces: unchanged `verifyExtraction` signature and `VerifiedExtraction` shape.

- [ ] **Step 1: Write the failing extraction test**

Create `tests/unit/pipeline-verify-extraction.test.ts` with two cycles, each with a deadline and an apply URL. Use a fake router that returns a valid batch. Define the fixtures in the file:

```ts
import { expect, test, vi } from 'vitest'
import { loadConfig } from '../../scripts/pipeline/config'
import { verifyExtraction } from '../../scripts/pipeline/verify-extraction'
import type { FetchLike } from '../../scripts/pipeline/http'
import type { Extraction, PageSnapshot, Router, SourceConfig } from '../../scripts/pipeline/types'

const SOURCE: SourceConfig = {
  sourceId: 'example',
  programId: 'example-program',
  provider: 'Example Provider',
  officialHosts: ['example.org'],
  pageUrls: ['https://example.org/'],
  indexUrls: [],
  discovery: false,
  archived: false,
  mode: 'extract',
}

const SNAPSHOT: PageSnapshot = {
  url: 'https://example.org/',
  finalUrl: 'https://example.org/',
  status: 200,
  contentType: 'text/html',
  hash: 'fixture-hash',
  text: 'Applications close on 1 December 2027. Apply at https://example.org/apply/.',
}

const CONFIG = loadConfig({}, process.cwd())
const fakeFetchOk: FetchLike = async () => new Response(null, { status: 200 })

function extractionWithTwoCycles(): Extraction {
  const cycle = () => ({
    label: '2027/28 intake',
    status: null,
    dates: { opens: null, deadline: '2027-12-01', resultsDate: null, studyStart: null },
    apply: { url: 'https://example.org/apply/', portalName: null, fee: null },
    evidence: [
      { field: 'deadline' as const, quote: 'close on 1 December 2027', sourceUrl: 'https://example.org/' },
      { field: 'applyUrl' as const, quote: 'Apply at https://example.org/apply/', sourceUrl: 'https://example.org/' },
    ],
  })
  return { pageKind: 'program', cycles: [cycle(), cycle()], guide: null }
}
```

The test:

```ts
test('two cycles with deadlines and apply links use one verifier call', async () => {
  const complete = vi.fn(async () => ({
    text: JSON.stringify({
      results: [
        { id: 'deadline-0', agreed: true, quote: 'close on 1 December 2027', reason: 'stated' },
        { id: 'deadline-1', agreed: true, quote: 'close on 1 December 2027', reason: 'stated' },
        { id: 'applyUrl-0', agreed: true, quote: 'Apply at https://example.org/apply/', reason: 'linked' },
        { id: 'applyUrl-1', agreed: true, quote: 'Apply at https://example.org/apply/', reason: 'linked' },
      ],
    }),
    providerId: 'gemini' as const,
    model: 'test-model',
  }))
  const router: Router = { available: () => ['gemini'], complete }

  const verified = await verifyExtraction(
    router,
    SOURCE,
    SNAPSHOT,
    extractionWithTwoCycles(),
    ['groq'],
    CONFIG,
    '2026-11-30',
    fakeFetchOk,
  )

  expect(complete).toHaveBeenCalledTimes(1)
  expect(verified.verifiedFields.has('deadline')).toBe(true)
  expect(verified.verifiedFields.has('applyUrl')).toBe(true)
  expect(verified.warnings).toEqual([])
})
```

`CONFIG` can be `loadConfig({}, process.cwd())`; `promptsDir` resolves to the real `pipeline/prompts`. The snapshot text must contain both quotes; the official host is `example.org`; the fake fetch returns 200 for the apply URL.

Add a provisional case: the batch says `agreed: false` for one deadline; `verifiedFields` must not contain `deadline`, and the warning is recorded.

- [ ] **Step 2: Run the extraction test to verify it fails**

Run: `npx vitest run tests/unit/pipeline-verify-extraction.test.ts`
Expected: FAIL — the code still makes one call per fact, so `complete` is called four times.

- [ ] **Step 3: Replace the per-fact loops**

In `verify-extraction.ts`:
- Keep the deterministic deadline mutation exactly as it is: a deadline that fails the inline checks is set to `null` and its evidence removed.
- Collect every remaining deadline as `{ id: \`deadline-${index}\`, fact }`.
- Keep the deterministic apply checks as they are (`evidence` present, `quoteAppearsIn`, `isAllowedApplyUrl`). An apply URL that fails one of them sets `allVerified = false` and is **not** collected; it must not become a verifier request. Collect every remaining apply URL as `{ id: \`applyUrl-${index}\`, fact }`.
- Call `verifyFacts` **once** with all collected facts, so one extraction costs one batch call. Pass the combined options `{ today, officialHosts: source.officialHosts, fetchImpl }`; precheck reads only the options its fact type needs. If the collected list is empty, skip the call.
- Apply results by id. A missing or non-verified result sets the owning group's `allVerified = false` and adds its reason to `warnings`; it never verifies.
- Keep `verifiedFields.add('deadline')` / `'applyUrl'` only when every fact in that group verified.
- Leave `opens`, `resultsDate`, `studyStart`, and the guide checks unchanged.

In `pipeline-run.test.ts`, extend `fakeRouter` with a batch branch before the single-fact branch:

```ts
if (request.task === 'verify' && request.system.includes('batch')) {
  const ids = [...request.user.matchAll(/"id":\s*"([^"]+)"/g)].map((match) => match[1]!)
  return {
    text: JSON.stringify({
      results: ids.map((id) => ({
        id,
        agreed: options.verify !== 'provisional',
        quote: id.startsWith('applyUrl')
          ? 'Apply at https://example.org/apply/'
          : 'close on 1 December 2027',
        reason: 'supported',
      })),
    }),
    providerId: 'gemini',
    model: 'test-model',
  }
}
```

This keeps the existing `options.verify === 'provisional'` behaviour and the existing run assertions.

- [ ] **Step 4: Run the extraction and run tests**

Run: `npx vitest run tests/unit/pipeline-verify-extraction.test.ts tests/unit/pipeline-run.test.ts tests/unit/pipeline-verify.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add scripts/pipeline/verify-extraction.ts tests/unit/pipeline-verify-extraction.test.ts tests/unit/pipeline-run.test.ts
git commit -m "perf(pipeline): batch the verifier inside extraction"
```

---

### Task 7b: Prove body facts are copied from the page

**Why:** The flexible `details` channel is how a fact with no dedicated field reaches the page (seat counts, stipend amounts, document lists, timings). It currently trusts the model's text and only checks the block's `sourceUrl` host. A fabricated sentence could therefore render as "Reported on the official page". This task makes the channel safe: every block must carry a verbatim quote that exists on the page, or it is dropped. It also fixes a real loss: `mergeExtractions` currently drops `details` on chunked pages, so a long page's body facts vanish.

**Files:**
- Modify: `src/lib/schema.ts` (`DetailBlockSchema`: optional `quote` on the four content block types)
- Modify: `scripts/pipeline/extract.ts` (`mergeExtractions`, new `gateDetailQuotes`, apply it in `extractScholarship`)
- Modify: `pipeline/prompts/extract.md` (quote rule and block examples)
- Test: `tests/unit/pipeline-extract.test.ts`

**Interfaces:**
- Consumes: `quoteAppearsIn(quote, sourceText)` from `./text`; `DetailBlock` from `../../src/lib/schema`.
- Produces:
  - `DetailBlock` paragraph, bullets, key-values, and table variants gain `quote?: string`.
  - `gateDetailQuotes(extraction: Extraction, pageText: string): Extraction` — drops every content block whose quote is missing or not on the page; keeps headings; returns `details: undefined` when nothing survives.
  - `mergeExtractions` keeps `details` from both sides, de-duplicated by block JSON.

- [ ] **Step 1: Write the failing tests**

Add to `tests/unit/pipeline-extract.test.ts`:

```ts
test('a body block survives only when its quote is on the page', async () => {
  const details = [
    { type: 'heading', heading: 'What is covered' },
    {
      type: 'paragraph',
      heading: 'Stipend',
      text: 'A monthly stipend of GBP 1,000 is paid.',
      quote: 'A monthly stipend of GBP 1,000 is paid.',
      sourceUrl: PAGE_URL,
    },
    {
      type: 'bullets',
      heading: 'Documents',
      items: ['Two reference letters'],
      quote: 'You will need two reference letters and a statement of purpose.',
      sourceUrl: PAGE_URL,
    },
    {
      type: 'key-values',
      heading: 'Seats',
      rows: [['Seats', '12']],
      quote: 'There are 12 seats each year.',
      sourceUrl: PAGE_URL,
    },
  ]
  const router = {
    available: () => ['groq' as const],
    complete: async () => ({
      providerId: 'groq' as const,
      model: 'test-model',
      text: JSON.stringify({ ...validExtraction(), details }),
    }),
  }

  const { extraction } = await extractScholarship({
    source: SOURCE,
    snapshot: SNAPSHOT,
    promptsDir: PROMPTS_DIR,
    router,
  })

  expect(extraction.details).toEqual([details[0], details[2]])
})

test('mergeExtractions keeps body blocks from both sides without duplicates', () => {
  const paragraph = {
    type: 'paragraph' as const,
    text: 'A monthly stipend is paid.',
    quote: 'You will need two reference letters',
    sourceUrl: PAGE_URL,
  }
  const merged = mergeExtractions(
    { ...validExtraction(), details: [paragraph] },
    {
      ...validExtraction(),
      details: [paragraph, { type: 'heading' as const, heading: 'Extra' }],
    },
  )

  expect(merged.details).toEqual([paragraph, { type: 'heading', heading: 'Extra' }])
})
```

The first test drops the paragraph (its quote is not in `PAGE_TEXT`) and the key-values block (same reason), keeps the heading and the bullets block, and proves the gate runs on the real `extractScholarship` path. The second proves a chunked page does not lose the earlier chunk's body.

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run tests/unit/pipeline-extract.test.ts`
Expected: FAIL — `details` returns all four blocks, and `mergeExtractions` returns `undefined` details.

- [ ] **Step 3: Add the optional quote to the schema**

In `src/lib/schema.ts`, add `quote: z.string().min(1).optional()` to the `paragraph`, `bullets`, `key-values`, and `table` objects in `DetailBlockSchema`. Leave `heading` unchanged. Optional keeps hand-written and image-extracted data valid; the pipeline gate is what makes it required in practice.

- [ ] **Step 4: Merge and gate the blocks**

In `scripts/pipeline/extract.ts`, add before `return` in `mergeExtractions`:

```ts
const seenDetails = new Set<string>()
const details = [...(base.details ?? []), ...(addition.details ?? [])].filter(
  (block) => {
    const key = JSON.stringify(block)
    if (seenDetails.has(key)) return false
    seenDetails.add(key)
    return true
  },
)
```

and include it in the returned object:

```ts
return {
  pageKind,
  cycles: mergedCycles,
  guide,
  ...(details.length > 0 ? { details } : {}),
}
```

Add the gate as an exported function:

```ts
/**
 * Body blocks are shown as "reported on the official page", so each one must
 * quote a sentence that is actually there. A heading is a label, not a fact.
 */
export function gateDetailQuotes(extraction: Extraction, pageText: string): Extraction {
  if (!extraction.details || extraction.details.length === 0) return extraction
  const kept = extraction.details.filter((block) => {
    if (block.type === "heading") return true
    return typeof block.quote === "string" && quoteAppearsIn(block.quote, pageText)
  })
  if (kept.length === extraction.details.length) return extraction
  return { ...extraction, details: kept.length > 0 ? kept : undefined }
}
```

Apply it on both return paths of `extractScholarship`:

```ts
if (chunks.length <= 1) {
  const result = await completeExtraction(
    router,
    buildExtractRequest(source, snapshot, promptsDir),
    promptsDir,
  )
  return { ...result, extraction: gateDetailQuotes(result.extraction, snapshot.text) }
}
```

```ts
return {
  extraction: gateDetailQuotes(currentExtraction!, snapshot.text),
  providerId: lastProviderId,
  providerIds: [...usedProviders],
  keyLabel: lastKeyLabel,
}
```

`extract-image.ts` is unchanged: it has no page text to check against, so it keeps the existing host gate in `publish.ts`.

- [ ] **Step 5: Require the quote in the prompt**

In `pipeline/prompts/extract.md`, add `"quote":"..."` to the paragraph, bullets, key-values, and table examples in the Details section, and add this rule:

> Every paragraph, list, key-value block, and table needs `quote`: one sentence copied character for character from the page that states what the block says. A block whose `quote` is not on the page is thrown away. A `heading` needs no quote.

Also fix a contradiction in the same file. The rules currently say "The top-level object has exactly three keys: `pageKind`, `cycles`, `guide`", while the Details section asks for a fourth key, `details`. Replace that sentence with:

> The top-level object has exactly these keys: `pageKind`, `cycles`, `guide`, and optionally `details`. Put `evidence` inside each cycle. Never add `sourceUrl`, `evidence`, or any other key at the top level.

A model told "exactly three keys" may drop the body it was just asked to return.

- [ ] **Step 6: Run the extraction, schema, and render tests**

Run: `npx vitest run tests/unit/pipeline-extract.test.ts tests/unit/schema.test.ts tests/unit/detail-blocks.test.ts`
Expected: PASS. The old "unknown block is dropped" test still passes because it calls `parseExtraction`, not `extractScholarship`.

- [ ] **Step 7: Commit**

```bash
git add src/lib/schema.ts scripts/pipeline/extract.ts pipeline/prompts/extract.md tests/unit/pipeline-extract.test.ts
git commit -m "fix(pipeline): require body blocks to quote the page and keep them across chunks"
```

---

### Task 8: Run profiles, discovery budgets, and environment overrides

**Files:**
- Modify: `scripts/pipeline/types.ts` (move `DiscoveryBudgets`; extend `PipelineConfig`)
- Modify: `scripts/pipeline/config.ts`
- Modify: `scripts/pipeline/discover.ts` (import/re-export the moved type)
- Modify: `scripts/pipeline/run.ts` (pass `config.discovery`)
- Modify: `.env.example`
- Test: `tests/unit/pipeline-config.test.ts`

**Interfaces:**
- Produces:
  - `type PipelineProfile = 'steady' | 'boost'`
  - `class ConfigError extends Error`
  - `PipelineConfig.profile: PipelineProfile`
  - `PipelineConfig.discovery: DiscoveryBudgets`
  - Env overrides: `PIPELINE_PROFILE`, `PIPELINE_DAILY_CALL_LIMIT`, `PIPELINE_DISCOVERY_ROUNDS`, `PIPELINE_DISCOVERY_QUERIES`, `PIPELINE_DISCOVERY_FETCHES`, `PIPELINE_DISCOVERY_CANDIDATES`, `PIPELINE_SEARCH_QUERIES`, `PIPELINE_SEARCH_FETCHES`.

- [ ] **Step 1: Write the failing config tests**

Add to `tests/unit/pipeline-config.test.ts`:

```ts
test('the default profile is the lean steady profile', () => {
  const config = loadConfig({}, '/srv/app')
  expect(config.profile).toBe('steady')
  expect(config.dailyCallLimit).toBe(180)
  expect(config.discovery.maxRounds).toBe(3)
  expect(config.discovery.maxQueriesPerRun).toBe(18)
  expect(config.discovery.maxFetchesPerRun).toBe(40)
  expect(config.search.budgets.maxQueriesPerRun).toBe(12)
})

test('boost raises the local budgets without changing vendor quotas', () => {
  const config = loadConfig({ PIPELINE_PROFILE: 'boost' }, '/srv/app')
  expect(config.profile).toBe('boost')
  expect(config.dailyCallLimit).toBe(300)
  expect(config.discovery.maxRounds).toBe(5)
  expect(config.discovery.maxQueriesPerRun).toBe(30)
  expect(config.discovery.maxFetchesPerRun).toBe(60)
  expect(config.search.budgets.maxQueriesPerRun).toBe(20)
})

test('environment values override the profile', () => {
  const config = loadConfig(
    {
      PIPELINE_PROFILE: 'boost',
      PIPELINE_DAILY_CALL_LIMIT: '50',
      PIPELINE_DISCOVERY_ROUNDS: '1',
      PIPELINE_SEARCH_FETCHES: '5',
    },
    '/srv/app',
  )
  expect(config.dailyCallLimit).toBe(50)
  expect(config.discovery.maxRounds).toBe(1)
  expect(config.search.budgets.maxFetchesPerRun).toBe(5)
})

test('an empty profile from a scheduled workflow means steady', () => {
  expect(loadConfig({ PIPELINE_PROFILE: '' }, '/srv/app').profile).toBe('steady')
})

test('an unknown profile and a non-positive override fail fast', () => {
  expect(() => loadConfig({ PIPELINE_PROFILE: 'turbo' }, '/srv/app')).toThrow(ConfigError)
  expect(() => loadConfig({ PIPELINE_DAILY_CALL_LIMIT: '0' }, '/srv/app')).toThrow(ConfigError)
  expect(() => loadConfig({ PIPELINE_DISCOVERY_ROUNDS: 'many' }, '/srv/app')).toThrow(ConfigError)
})
```

- [ ] **Step 2: Run the config tests to verify they fail**

Run: `npx vitest run tests/unit/pipeline-config.test.ts`
Expected: FAIL — `profile` and `discovery` are undefined and unknown profiles do not throw.

- [ ] **Step 3: Implement the profiles**

Move the `DiscoveryBudgets` interface from `discover.ts` to `types.ts`; in `discover.ts` import it and re-export the type for existing imports. Keep `DEFAULT_DISCOVERY_BUDGETS` in `discover.ts`.

In `config.ts`:

```ts
export type PipelineProfile = 'steady' | 'boost'

export class ConfigError extends Error {}

const PROFILE_OVERRIDES: Record<PipelineProfile, {
  dailyCallLimit: number
  discovery: Partial<DiscoveryBudgets>
  search: Partial<Pick<SearchBudgets, 'maxQueriesPerRun' | 'maxFetchesPerRun'>>
}> = {
  steady: { dailyCallLimit: 180, discovery: {}, search: {} },
  boost: {
    dailyCallLimit: 300,
    discovery: {
      maxRounds: 5,
      maxQueriesPerRun: 30,
      maxFetchesPerRun: 60,
      maxCandidatesPerRun: 16,
      maxClassifyCalls: 40,
    },
    search: { maxQueriesPerRun: 20, maxFetchesPerRun: 30 },
  },
}
```

These are local safety caps, not vendor quotas. The comment must say so. Do not raise `softDeadlineMs` or `hardDeadlineMs`; the workflow job is still 45 minutes.

`readProfile(value)` maps `undefined`/`''` to `steady`, accepts `steady`/`boost`, and throws `ConfigError` otherwise. `readPositiveInt(env, name, fallback)` returns the fallback when the value is absent or empty, throws `ConfigError` for zero, negatives, fractions, and non-numbers.

Build `discovery` as `{ ...DEFAULT_DISCOVERY_BUDGETS, ...PROFILE_OVERRIDES[profile].discovery }`, then apply the discovery env overrides. Build `search.budgets` as `{ ...DEFAULT_SEARCH_BUDGETS, ...PROFILE_OVERRIDES[profile].search }`, then apply the search env overrides.

In `run.ts`, pass the budgets:

```ts
discoveryResult = await runDiscovery({
  config,
  router,
  store,
  sources: activeSources,
  now,
  fetchImpl,
  budgets: config.discovery,
  sleep: options.sleep,
  random: options.random,
})
```

In `.env.example`, document `PIPELINE_PROFILE=steady` and the commented overrides.

- [ ] **Step 4: Run the config, discover, and run tests**

Run: `npx vitest run tests/unit/pipeline-config.test.ts tests/unit/pipeline-discover.test.ts tests/unit/pipeline-run.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add scripts/pipeline/types.ts scripts/pipeline/config.ts scripts/pipeline/discover.ts scripts/pipeline/run.ts .env.example tests/unit/pipeline-config.test.ts
git commit -m "feat(pipeline): add steady and boost profiles with explicit budgets"
```

---

### Task 9: Bound the checkpoint state

**Files:**
- Modify: `scripts/pipeline/state.ts` (`pruneState`)
- Modify: `scripts/pipeline/run.ts` (call it before the final state write)
- Test: `tests/unit/pipeline-state.test.ts`, `tests/unit/pipeline-run.test.ts`

**Interfaces:**
- Produces:
  - `interface PruneOptions { callHistoryDays?: number; seenUrlDays?: number; queryDays?: number; maxQueries?: number; searchCacheDays?: number }`
  - `pruneState(state: PipelineState, now: Date, options?: PruneOptions): PipelineState`

- [ ] **Step 1: Write the failing prune tests**

Add to `tests/unit/pipeline-state.test.ts` (extend the existing `../../scripts/pipeline/state` import with `emptyDiscovery` and `pruneState`):

```ts
test('pruning keeps today and drops old call history', () => {
  let state = emptyState()
  state = recordProviderCall(state, 'groq', '2026-01-01')
  state = recordProviderCall(state, 'groq', '2026-11-27')
  state = recordProviderCall(state, 'groq', '2026-11-27', 'groq:1')

  const pruned = pruneState(state, new Date('2026-11-27T06:00:00.000Z'))

  expect(pruned.providers.groq?.callsByDay['2026-01-01']).toBeUndefined()
  expect(pruned.providers.groq?.callsByDay['2026-11-27']).toBe(2)
  expect(pruned.providers.groq?.keys?.['groq:1']?.callsByDay['2026-11-27']).toBe(1)
})

test('pruning keeps recent discovery state and caps old queries', () => {
  let state = emptyState()
  state = {
    ...state,
    discovery: {
      ...emptyDiscovery(),
      seenUrls: {
        old: { firstSeenAt: '2025-01-01T00:00:00.000Z', status: 200 },
        recent: { firstSeenAt: '2026-11-01T00:00:00.000Z', status: 200 },
      },
      queries: [
        { id: 'a', text: 'a', round: 1, origin: 'seed', createdAt: '2025-01-01T00:00:00.000Z' },
        { id: 'b', text: 'b', round: 1, origin: 'seed', createdAt: '2026-11-01T00:00:00.000Z' },
        { id: 'c', text: 'c', round: 1, origin: 'seed', createdAt: '2026-11-02T00:00:00.000Z' },
      ],
    },
  }

  const pruned = pruneState(state, new Date('2026-11-27T06:00:00.000Z'), { maxQueries: 2 })

  expect(pruned.discovery?.seenUrls.old).toBeUndefined()
  expect(pruned.discovery?.seenUrls.recent).toBeTruthy()
  expect(pruned.discovery?.queries.map((query) => query.id)).toEqual(['b', 'c'])
})

test('pruning is idempotent and leaves the current run items alone', () => {
  let state = emptyState()
  state = startOrResumeRun(state, 'run-1', '2026-11-27T06:00:00.000Z')
  state = updateItem(state, 'source|url', {
    state: 'pending',
    attempts: 0,
    hash: null,
    lastError: null,
    updatedAt: '2026-11-27T06:00:00.000Z',
  })
  const once = pruneState(state, new Date('2026-11-27T06:00:00.000Z'))
  expect(pruneState(once, new Date('2026-11-27T06:00:00.000Z'))).toEqual(once)
  expect(once.run?.items['source|url']?.state).toBe('pending')
})
```

- [ ] **Step 2: Run the state tests to verify they fail**

Run: `npx vitest run tests/unit/pipeline-state.test.ts`
Expected: FAIL — `pruneState` is not exported.

- [ ] **Step 3: Implement `pruneState` and call it from the run**

Defaults: 35 days for call history, 180 days for seen URLs and pages, 365 days for queries with a cap of 2,000, and 7 days for the search cache. Filter `callsByDay` keys by the `YYYY-MM-DD` cutoff; filter `seenUrls` by `firstSeenAt`; filter `queries` by `createdAt`, then keep the newest `maxQueries` in their original order; filter `search.cache` by `at`; filter `pages` by `lastFetchedAt`. Keep `run`, `sources`, `providers[].keys` entries, and `lastSuccessfulRun`. Return a new object; never mutate the input.

In `run.ts`, import `pruneState` and wrap the final status write:

```ts
state = pruneState(
  {
    ...state,
    run: state.run === null ? null : { ...state.run, status },
    lastSuccessfulRun:
      status === 'complete' && failed.length === 0 ? startedAt : state.lastSuccessfulRun,
  },
  now,
)
store.set(state)
```

Add a run-level test to `pipeline-run.test.ts` that seeds an old day (`2020-01-01`) and today, runs the pipeline with that store, and asserts the old day is gone while today's count remains.

- [ ] **Step 4: Run the state and run tests**

Run: `npx vitest run tests/unit/pipeline-state.test.ts tests/unit/pipeline-run.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add scripts/pipeline/state.ts scripts/pipeline/run.ts tests/unit/pipeline-state.test.ts tests/unit/pipeline-run.test.ts
git commit -m "perf(pipeline): prune old checkpoint history"
```

---

### Task 10: Parallel `npm run check`

**Files:**
- Create: `scripts/check.sh`
- Modify: `package.json` (add `"check": "bash scripts/check.sh"`)

**Interfaces:**
- Produces: one command that runs typecheck, unit tests, and eval concurrently and fails if any fails.

- [ ] **Step 1: Write the script**

```bash
#!/usr/bin/env bash
set -uo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$root"
out="$root/test-results/check"
mkdir -p "$out"

pids=()
run() {
  local name="$1"
  shift
  "$@" >"$out/$name.log" 2>&1 &
  pids+=("$!")
}

run typecheck npm run typecheck
run unit npm test
run eval npm run eval

status=0
for pid in "${pids[@]}"; do
  if ! wait "$pid"; then status=1; fi
done

if [ "$status" -ne 0 ]; then
  for log in "$out"/*.log; do
    echo "--- $log ---"
    tail -n 40 "$log"
  done
  exit 1
fi

echo "typecheck, unit tests, and eval passed in parallel."
```

- [ ] **Step 2: Verify the script parses and runs**

Run: `bash -n scripts/check.sh && npm run check`
Expected: PASS; the measured parallel time is about 10 seconds on this machine (the checkpoint recorded 10.35s). If any leg fails, the script prints its log and exits 1.

- [ ] **Step 3: Commit**

```bash
git add scripts/check.sh package.json
git commit -m "chore: run typecheck, unit tests, and eval in parallel"
```

---

### Task 11: Split CI into parallel checks and e2e jobs

**Files:**
- Modify: `.github/workflows/ci.yml`

**Interfaces:**
- Consumes: `npm run check` from Task 10.
- Produces: two independent jobs, `checks` and `e2e`, so wall time is the slower job, not the sum.

- [ ] **Step 1: Replace the single job**

```yaml
name: CI

on:
  push:
  pull_request:

permissions:
  contents: read

concurrency:
  group: ci-${{ github.workflow }}-${{ github.ref }}
  cancel-in-progress: true

jobs:
  checks:
    runs-on: ubuntu-latest
    timeout-minutes: 15
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7
      - uses: actions/setup-node@949feb2413d6458794dcd2491c4babbbce0c15c1 # v7
        with:
          node-version: 24
          cache: npm
      - run: npm ci
      - name: Dependency audit
        run: npm audit --audit-level=high
      - run: npm run check
      - run: npm run build

  e2e:
    runs-on: ubuntu-latest
    timeout-minutes: 20
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7
      - uses: actions/setup-node@949feb2413d6458794dcd2491c4babbbce0c15c1 # v7
        with:
          node-version: 24
          cache: npm
      - run: npm ci
      - run: npx playwright install --with-deps chromium
      - run: npm run test:e2e
      - name: Upload design screenshots
        if: always()
        uses: actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9 # v7
        with:
          name: design-review-screenshots
          path: test-results/design-review/
          if-no-files-found: ignore
          retention-days: 14
```

No `needs`; the jobs are intentionally parallel. `npm run test:e2e` rebuilds the site itself, so the e2e job does not need `npm run build`.

- [ ] **Step 2: Verify the YAML and both legs locally**

Run: `python3 -c "import yaml; yaml.safe_load(open('.github/workflows/ci.yml'))" && npm run check && npm run build && npm run test:e2e`
Expected: YAML parses; all commands pass. After pushing, `gh run watch` should show `checks` and `e2e` running at the same time.

- [ ] **Step 3: Commit**

```bash
git add .github/workflows/ci.yml
git commit -m "ci: run checks and e2e in parallel"
```

---

### Task 12: Add the profile input to the pipeline workflow

**Files:**
- Modify: `.github/workflows/pipeline.yml`

**Interfaces:**
- Consumes: `PIPELINE_PROFILE` from Task 8.
- Produces: a manual `profile` choice (`steady` or `boost`), defaulting to `steady`; the cron stays `steady`.

- [ ] **Step 1: Add the input and environment**

Under `workflow_dispatch.inputs`, add:

```yaml
      profile:
        description: 'Run profile (steady for cron, boost for a manual full run)'
        type: choice
        options:
          - steady
          - boost
        default: steady
```

In the `Refresh in checkpointed segments` step's `env`, add:

```yaml
          PIPELINE_PROFILE: ${{ inputs.profile || 'steady' }}
```

Keep `force_search` unchanged. A manual full run is `profile: boost` plus `force_search: true`.

- [ ] **Step 2: Verify the YAML and the expression**

Run: `python3 -c "import yaml; yaml.safe_load(open('.github/workflows/pipeline.yml'))" && grep -n "PIPELINE_PROFILE" .github/workflows/pipeline.yml`
Expected: YAML parses and the env line is present.

- [ ] **Step 3: Commit**

```bash
git add .github/workflows/pipeline.yml
git commit -m "ci(pipeline): add a steady or boost run profile"
```

---

### Task 12b: Keep the scheduled loop going while pages remain

**Why:** `run.ts` ends every non-paused run with `status: "complete"`, even when `maxItems` cut the queue. The workflow's `[ "$status" != "running" ] && break` therefore exits after the first 20 pages on every run. Discovery can add a bulk batch, and the tail is silently dropped. This task gives the report a `remaining` count and makes the loop break on empty work, not on a complete status.

**Files:**
- Modify: `scripts/pipeline/types.ts` (`RunReport.remaining`)
- Modify: `scripts/pipeline/run.ts` (compute it after the queue loop)
- Modify: `scripts/pipeline/report.ts` (summary line)
- Modify: `.github/workflows/pipeline.yml` (loop condition)
- Test: `tests/unit/pipeline-run.test.ts`, `tests/unit/pipeline-report.test.ts`

**Interfaces:**
- Produces: `RunReport.remaining: number` — known pages in this run's queue that were not attempted because the run hit `maxItems`. Pages skipped because their source is unhealthy are excluded, so a stuck source cannot make the loop spin.

- [ ] **Step 1: Write the failing tests**

Add to `tests/unit/pipeline-run.test.ts`:

```ts
test('the report counts the known pages the item cap left behind', async () => {
  const f = fixture([
    source({ pageUrls: [PAGE_URL, 'https://example.org/scholarships/second/'] }),
  ])
  const store = createMemoryStore()

  const capped = await run(f, { store, maxItems: 1 })
  expect(capped.report.checked).toBe(1)
  expect(capped.report.remaining).toBe(1)

  const drained = await run(f, { store, maxItems: 20, now: LATER })
  expect(drained.report.remaining).toBe(0)
})
```

In `tests/unit/pipeline-report.test.ts`, add `remaining: 0` to the `report()` fixture (the field is required) and assert the summary line:

```ts
expect(markdown).toContain('Remaining: 0')
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run tests/unit/pipeline-run.test.ts tests/unit/pipeline-report.test.ts`
Expected: FAIL — `remaining` is undefined, and the report fixture does not type-check.

- [ ] **Step 3: Compute and report the count**

In `scripts/pipeline/types.ts`, after `checked: number`:

```ts
/** Known pages the queue did not reach because the run hit `maxItems`. */
remaining: number
```

In `scripts/pipeline/run.ts`, after the queue loop (before `if (status !== "paused")`):

```ts
// Pages the cap left behind. Unhealthy-source skips are excluded: they are
// not work waiting for the next segment.
const remaining = Math.max(0, queue.length - processed - skipped.length)
```

Add `remaining,` to the report object next to `checked`.

In `scripts/pipeline/report.ts`, add after the Checked line:

```ts
`- Remaining: ${report.remaining}`,
```

- [ ] **Step 4: Make the workflow loop on remaining work**

In `.github/workflows/pipeline.yml`, replace the tail of the `for` loop (from `[ "$code" -ne 0 ] && exit "$code"` to `done`) with:

```bash
            [ "$code" -ne 0 ] && exit "$code"
            if [ -f pipeline/state.json ]; then
              status=$(node -e "const s=require('./pipeline/state.json'); process.stdout.write(s.run?.status ?? 'complete')")
            else
              status=complete
            fi
            # Paused means out of quota or out of time: stop and resume later.
            [ "$status" = "paused" ] && break
            report="$(ls -t pipeline/runs/*.json 2>/dev/null | head -1 || true)"
            remaining=0
            if [ -n "$report" ]; then
              remaining=$(node -e "const fs=require('node:fs'); const r=JSON.parse(fs.readFileSync(process.argv[1],'utf8')); process.stdout.write(String(r.remaining ?? 0))" "$report")
            fi
            case "$remaining" in ''|*[!0-9]*) remaining=0 ;; esac
            # Complete with pages left means the cap cut the queue: run another segment.
            [ "$remaining" -eq 0 ] && break
          done
```

The loop still stops after 10 segments (200 pages a day). That is the cron's safety cap; the local wrapper in Task 13 remains the way to drain a large backlog in one process.

- [ ] **Step 5: Verify the YAML and the new lines**

Run:

```bash
python3 -c "import yaml; yaml.safe_load(open('.github/workflows/pipeline.yml'))"
grep -n "remaining" .github/workflows/pipeline.yml
grep -n "Remaining:" scripts/pipeline/report.ts
```

Expected: YAML parses; the loop reads `remaining`; the summary prints it.

- [ ] **Step 6: Commit**

```bash
git add scripts/pipeline/types.ts scripts/pipeline/run.ts scripts/pipeline/report.ts .github/workflows/pipeline.yml tests/unit/pipeline-run.test.ts tests/unit/pipeline-report.test.ts
git commit -m "fix(ci): run another segment while the report shows pages remaining"
```

---

### Task 13: One-command manual full run

**Files:**
- Create: `scripts/run-pipeline-full.sh`
- Modify: `package.json` (add `"pipeline:full": "bash scripts/run-pipeline-full.sh"`)

**Interfaces:**
- Consumes: `.env`, `npm run check`, the pipeline CLI flags (`--live`, `--dry-run`, `--max-items`, `--no-discovery`, `--force-search`, `--source`), and `PIPELINE_PROFILE`.
- Produces: a timestamped log under `test-results/manual/`, a non-zero exit on failure, and explicit next steps on success. It never commits.

- [ ] **Step 1: Write the wrapper**

```bash
#!/usr/bin/env bash
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$root"

profile="${PIPELINE_PROFILE:-boost}"
max_items=1000
dry_run=0
run_checks=1
force_search=1
discovery=1
source_id=""

usage() {
  cat <<'TEXT'
Run the full scholarship pipeline with the keys in .env.

  --profile steady|boost   Local budget profile (default: boost)
  --max-items N            Maximum known pages to check (default: 1000)
  --dry-run                Fetch and model, but write no data or state
  --no-checks              Skip the parallel typecheck/test/eval gate
  --no-force-search        Respect the 20-hour search frequency guard
  --no-discovery           Check known pages only
  --source ID              Run one registry source
  -h, --help               Show this help

The script never commits. Review the newest report under pipeline/runs/,
then commit src/data and pipeline deliberately.
TEXT
}

while [ $# -gt 0 ]; do
  case "$1" in
    --profile) profile="${2:?}"; shift 2 ;;
    --max-items) max_items="${2:?}"; shift 2 ;;
    --dry-run) dry_run=1; shift ;;
    --no-checks) run_checks=0; shift ;;
    --no-force-search) force_search=0; shift ;;
    --no-discovery) discovery=0; shift ;;
    --source) source_id="${2:?}"; shift 2 ;;
    -h|--help) usage; exit 0 ;;
    *) echo "Unknown option: $1" >&2; usage >&2; exit 2 ;;
  esac
done

case "$profile" in
  steady|boost) ;;
  *) echo "Unknown profile: $profile" >&2; exit 2 ;;
esac

if [ ! -f .env ]; then
  echo "Missing .env. Copy .env.example, add keys, and never commit it." >&2
  exit 2
fi
if ! git check-ignore -q .env; then
  echo ".env is not ignored by git. Refusing to run." >&2
  exit 2
fi

if [ "$run_checks" -eq 1 ]; then
  npm run check
fi

args=(--max-items "$max_items")
if [ "$dry_run" -eq 1 ]; then
  args+=(--dry-run)
else
  args+=(--live)
fi
if [ "$force_search" -eq 1 ]; then
  args+=(--force-search)
fi
if [ "$discovery" -eq 0 ]; then
  args+=(--no-discovery)
fi
if [ -n "$source_id" ]; then
  args+=(--source "$source_id")
fi

mkdir -p test-results/manual
log="test-results/manual/$(date -u +%Y%m%dT%H%M%SZ).log"
echo "Profile: $profile"
echo "Log: $log"

set +e
PIPELINE_PROFILE="$profile" npx tsx --env-file=.env scripts/pipeline/main.ts "${args[@]}" 2>&1 | tee "$log"
code=${PIPESTATUS[0]}
set -e

if [ "$code" -ne 0 ]; then
  echo "Pipeline exited $code. Inspect the newest report under pipeline/runs/ and the log above." >&2
  exit "$code"
fi

echo "Pipeline finished. Review 'git status --short' and the newest report under pipeline/runs/."
echo "Commit src/data and pipeline only after the report is complete with no failures."
```

Make it executable: `chmod +x scripts/run-pipeline-full.sh`.

- [ ] **Step 2: Verify the wrapper without spending calls**

Run: `bash -n scripts/run-pipeline-full.sh && ./scripts/run-pipeline-full.sh --help`
Expected: the help text prints and exits 0. Then, with `.env` present, run the operator smoke test from Task 15 (`--dry-run --no-checks --max-items 2`).

- [ ] **Step 3: Commit**

```bash
git add scripts/run-pipeline-full.sh package.json
git commit -m "feat(pipeline): add a full-run wrapper with preflight checks"
```

---

### Task 14: Publish the rotation, full-run, and steady-state runbook

**Files:**
- Modify: `docs/runbook.md:464-518` (replace the Groq multi-key section)
- Modify: `.env.example`
- Test: documentation checks (below)

**Interfaces:**
- Consumes: Tasks 1-13.
- Produces: the operator procedure this plan's rollout follows.

- [ ] **Step 1: Replace the Groq multi-key section**

Replace `### Groq multi-key pool rotation` and its three configuration methods with `### Groq key policy and rotation`. It must state:

- Groq limits apply at the organization level; keys in one organization share 30 RPM / 1K RPD / 8K TPM / 200K TPD for `openai/gpt-oss-120b` (the table as served; the page also calls these Developer-plan base limits, so treat them as observed, not guaranteed).
- The acceptable-use quote: "beyond published parameters, rate limits, or use limitations, including by registering multiple accounts or orchestrating usage between multiple organizations" is prohibited. Link `https://console.groq.com/docs/legal/ai-policy`.
- One organization only. Multiple keys in it are for revocation resilience, not throughput. Before a full run, remove every other organization's key from the repository secrets and from `.env`, so the router cannot rotate across organizations. Do not create accounts or organizations for quota. For capacity, use the Groq Developer plan or Cloudflare Workers AI.
- Verification never uses Groq.
- How to rotate:
  1. Create the replacement key in the same organization/project (for Gemini, an **active** project; a new key in a suspended project will not help).
  2. Put it in `.env` and run `npm run keys -- check --live`.
  3. Update the GitHub secret without shell history:
     ```bash
     read -rsp "New key: " NEW_KEY; echo
     printf '%s' "$NEW_KEY" | gh secret set GEMINI_API_KEY_2
     unset NEW_KEY
     ```
  4. Run `npm run keys -- status`. A changed secret resets the stored cooldown/disable state automatically.
  5. Revoke the old key at the vendor only after the replacement passes a check and a run. Gemini's docs say not to delete the old key until the new one is active.
  6. Do not rotate while a workflow is queued or running; GitHub reads secrets at queue time.
- How to retire a label: `gh secret delete GEMINI_API_KEY_3`, remove it from `.env`, and run `npm run keys -- status`. The state keeps history; the key shows as not configured.
- Search-provider keys rotate the same way but have no `keys` CLI row: replace `BRAVE_API_KEY`, `TAVILY_API_KEY`, or `EXA_API_KEY_<n>` in `.env` and in the repository secret, then run one search-enabled segment to confirm. Brave and Tavily are single-account; Exa is one key per consenting account. Exa's limits are account-wide ($10/month credits, 10 QPS team-wide), Tavily's free plan is 1,000 credits/month, and Brave publishes no free query count. Do not create accounts to add quota; `DEFAULT_SEARCH_BUDGETS` caps are local safety caps, not vendor quotas.

- [ ] **Step 2: Add the inventory and the manual full run**

Add `### Key inventory (recorded 2026-12-01)` with a table of labels and health, explicitly marked as a snapshot; `npm run keys -- status` is the live source. Record:
- Gemini: `gemini:2` working; `gemini:3`, `5`, `7` suspended projects; `gemini:4` deleted service account; `gemini:6` free tier unavailable; `gemini:1` and `8` untested.
- Groq: 8 labels; organizations visible for 1, 2, 5, 6, 7, 8; 3 and 4 unknown until checked.
- Secrets present: `GEMINI_API_KEY_1..8`, `GROQ_API_KEY_1..8`, `EXA_API_KEY_1..4`, `TAVILY_API_KEY`. Add Cloudflare before relying on verification.

Add `### Run the full pipeline manually` with:
- Preflight: `npm run check`, `npm run keys -- status`.
- Dry run: `./scripts/run-pipeline-full.sh --dry-run --no-checks --max-items 2`.
- Live: `./scripts/run-pipeline-full.sh --profile boost`.
- Review `pipeline/runs/<runId>.json`, `pipeline/state.json`, and `git diff src/data`.
- The report must show `remaining: 0`. If it does not, rerun the same command; the state resumes at the pages left behind.
- Commit only a complete, failure-free run: `git add src/data pipeline && git commit -m "data: manual full refresh 2026-12-01"`.
- `src/data/run-status.json` flips only through `setRunStatusLive`; never edit it.
- Rollback: `git revert <sha>`. If one key is the cause, `npm run keys -- reset <label>`.

Add `### Profiles, parallel checks, and steady state`:
- `steady`: cron default, 180 local AI calls, 3 discovery rounds / 18 queries / 40 fetches / 10 candidates, 12 search queries / 20 fetches.
- `boost`: manual, 300 local AI calls, 5 rounds / 30 queries / 60 fetches / 16 candidates, 20 search queries / 30 fetches.
- These are local caps, not vendor quotas.
- `npm run check` runs typecheck, unit tests, and eval in parallel; CI runs `checks` and `e2e` in parallel.
- Checks never write `pipeline/state.json` or `src/data`, so they are safe to run beside a live pipeline. The full-run wrapper still gates first: a broken build should not spend API calls. The pipeline itself is one writer; its speed comes from batched verification, the evidence excerpt, and the profile budgets — not from running two pipeline processes.
- The scheduled workflow runs 20 pages per segment and now continues while the newest run report shows `remaining` above zero, up to 10 segments. A paused run stops the loop and resumes next time.
- Body blocks survive only when their `quote` is on the page; a block without one is dropped before publish, so a body fact is always something the official page actually says.
- Never run two pipeline processes against the same state file.
- After the manual run, leave `PIPELINE_PROFILE` unset (or `steady`) so the cron returns to the lean profile.

- [ ] **Step 3: Update `.env.example`**

Add `PIPELINE_PROFILE=steady` near the top, the commented overrides, a Cloudflare note ("independent verifier; copy a current text model id from the Workers AI catalog"), and a Groq note ("one organization only; multiple keys in it do not add throughput").

- [ ] **Step 4: Verify the documentation**

Run:

```bash
grep -n "orchestrating usage between multiple organizations" docs/runbook.md
grep -n "one organization" docs/runbook.md
grep -n "PIPELINE_PROFILE" .env.example docs/runbook.md
! grep -n "50, or 100 keys" docs/runbook.md
git diff --check
```

Expected: the quote and the one-organization rule are present; the old "50, or 100 keys" advice is gone; no whitespace errors.

- [ ] **Step 5: Commit**

```bash
git add docs/runbook.md .env.example
git commit -m "docs: rotate keys, run the full pipeline, and return to steady state"
```

---

### Task 15: Final gate and operator rollout

**Files:** none. This is the acceptance check.

- [ ] **Step 1: Run the full local gate**

```bash
npm run check
npm run build
npm run test:e2e
git diff --check
git status --short
```

Expected: typecheck, 336+ unit tests, eval fixtures, build, and e2e pass; `test-results/` and `.env` are not staged; no secrets appear in `git status`.

- [ ] **Step 2: Inspect key health without spending calls**

With `.env` present: `npm run keys -- status`
Expected: every configured label appears; dead Gemini labels show `disabled` or a cooldown; no key value is printed. The output is the input to the Phase 0 consolidation.

- [ ] **Step 3: Rotate and consolidate**

Follow Task 14's rotation procedure:
- Replace the dead Gemini labels with keys from active projects, or leave them out and rely on Cloudflare.
- Keep one Groq organization and remove the other organizations' secrets **before** the full run; the router must never rotate across organizations.
- Add Cloudflare `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, and `CLOUDFLARE_MODEL`; run `npm run keys -- check --live` to prove the verifier works.
- Do not create accounts, projects, or organizations for quota.

- [ ] **Step 4: Smoke-test the full run**

```bash
./scripts/run-pipeline-full.sh --dry-run --no-checks --max-items 2
```

Expected: the pipeline fetches and models, writes no data or state, and exits 0. The log is under `test-results/manual/`.

- [ ] **Step 5: Run the full pipeline**

```bash
./scripts/run-pipeline-full.sh --profile boost
```

Expected: the run drains the known pages, runs discovery, writes a report, and exits 0. If it pauses on quota, the state is resumable; rerun the same command. If it fails, read the report before changing anything.

- [ ] **Step 6: Verify the result before committing**

- `pipeline/runs/<newest>.json` has `status: "complete"`, `remaining: 0`, no `failed`, and no `unhealthy`.
- `src/data/run-status.json` is `live` only because this run was complete; if it is still `sample`, do not hand-edit it.
- `git diff src/data` shows only verified facts with sources; no provisional deadline was promoted to a date; no Apply button appears on a provisional cycle.
- Every rendered `details` block has a `quote` that appears in its source page; spot-check two or three programs that have details and confirm the body reads correctly.
- `git diff pipeline/state.json` shows bounded history, key fingerprints (not keys), and org ids (not secrets).

- [ ] **Step 7: Commit the data and return to steady state**

```bash
git add src/data pipeline
git commit -m "data: manual full refresh 2026-12-01"
git push
```

Leave `PIPELINE_PROFILE` unset or `steady`; the scheduled run uses the lean profile. Watch the next scheduled run and the CI `checks` and `e2e` jobs.

---

## Rollout order (do not reorder)

1. Merge Tasks 1-4 (key health). Run `npm run keys -- status`; no live calls yet.
2. Merge Tasks 5-9 (efficiency and proof), including 7b. Run `npm run check`; the pipeline is still on old budgets until Task 8 lands.
3. Merge Tasks 10-13 (tooling, CI, and the segment loop), including 12b. Verify the parallel jobs and the loop condition.
4. Run Task 14's runbook updates.
5. Execute Task 15: rotate, dry run, full run, verify, commit.
6. Keep the cron on `steady`; only use `boost` for a manual full run.

## Rollback

- **Bad code:** revert the task's commit; state schema changes are optional fields, so older state still loads.
- **Bad key:** `npm run keys -- reset <label>` clears the disable/cooldown; rotate the secret and the fingerprint reset does it automatically.
- **Bad data:** `git revert <data commit>` reverts `src/data` and `pipeline/state.json` together. Do not hand-edit `run-status.json`.
- **Quota pause:** rerun the same command; the checkpoint resumes. Do not start a second process against the same state file.
