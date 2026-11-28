# Gemini Multi-Key Support Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. AGENTS.md §12 requires the primary agent to implement; do not dispatch coding subagents. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let the pipeline read and rotate any number of Gemini API keys from `GEMINI_API_KEYS`, numbered `GEMINI_API_KEY_<n>`, and the legacy single `GEMINI_API_KEY`.

**Architecture:** Extend `loadConfig` to build a Gemini key pool with the same trim, de-duplicate, and label rules as the Groq pool. The router already rotates and cools per key, so no router change is needed. Wire the new environment names through the GitHub workflow and document them.

**Tech Stack:** TypeScript, Vitest, GitHub Actions, Astro pipeline scripts.

**Spec:** `docs/superpowers/specs/2026-11-29-gemini-multi-key-design.md`

## Global Constraints

- Mirror Groq key handling: trim, ignore empty values, de-duplicate by key value, sort numbered keys numerically, and label keys `gemini:<n>`.
- Keep the legacy `GEMINI_API_KEY` working: `gemini:1` when it is the only key, `gemini:default` when other keys exist.
- Labels must stay unique even when both `GEMINI_API_KEYS` and numbered secrets are set.
- An invalid or rejected Gemini key must cool only that key and leave the fact provisional; do not change router or verifier behavior.
- Do not change routing, `dailyCallLimit`, the router, published data, or the UI.
- Never log, print, or commit key values.
- Do not touch `new ui/`.
- Before the PR: `npm run typecheck`, `npm test`, `npm run eval`, `npm run build`, and `npm run test:e2e` must pass.

## Review Focus

- Both `GEMINI_API_KEYS` and numbered secrets set with different keys: every key is kept and no two keys share a label.
- The same key appears in more than one form: it appears once, under the first label assigned.
- Numbered secrets have gaps or high indices: keys are sorted numerically and labels match the indices.
- Delimited input contains commas, semicolons, newlines, and whitespace: keys are trimmed and empty parts are ignored.
- Legacy `GEMINI_API_KEY` appears alone or beside numbered keys: it is `gemini:1` alone and `gemini:default` beside them.

---

## Setup

- [ ] **Step 1: Create the feature branch**

Run: `git checkout -b feat/gemini-multi-key`
Expected: `Switched to a new branch 'feat/gemini-multi-key'`.

---

### Task 1: Gemini key pool parsing

**Files:**
- Modify: `scripts/pipeline/config.ts:24-30`
- Test: `tests/unit/pipeline-config.test.ts`

**Interfaces:**
- Consumes: `loadConfig(env: Record<string, string | undefined>, root?: string): PipelineConfig`
- Produces: `config.providers.gemini.keys: ProviderKeyConfig[]` with unique labels and trimmed keys; `config.providers.gemini.apiKey` is the first key.

- [ ] **Step 1: Write the failing tests**

Add these tests after the existing `GEMINI_MODEL` test:

```ts
test('GEMINI_API_KEY_1 through 8 configures a key pool', () => {
  const env: Record<string, string> = {}
  for (let i = 1; i <= 8; i++) {
    env[`GEMINI_API_KEY_${i}`] = `gemini-key-${i}`
  }
  const config = loadConfig(env, '/srv/app')
  expect(config.providers.gemini?.keys).toHaveLength(8)
  expect(config.providers.gemini?.keys?.[0]).toEqual({
    label: 'gemini:1',
    apiKey: 'gemini-key-1',
  })
  expect(config.providers.gemini?.keys?.[7]).toEqual({
    label: 'gemini:8',
    apiKey: 'gemini-key-8',
  })
  expect(config.providers.gemini?.apiKey).toBe('gemini-key-1')
})

test('GEMINI_API_KEYS parses comma, semicolon, and newline separated keys', () => {
  const config = loadConfig(
    { GEMINI_API_KEYS: ' key-a, key-b;key-c\n key-d \n\n' },
    '/srv/app',
  )
  expect(config.providers.gemini?.keys).toEqual([
    { label: 'gemini:1', apiKey: 'key-a' },
    { label: 'gemini:2', apiKey: 'key-b' },
    { label: 'gemini:3', apiKey: 'key-c' },
    { label: 'gemini:4', apiKey: 'key-d' },
  ])
})

test('GEMINI_API_KEY_<number> handles gaps and high indices', () => {
  const config = loadConfig(
    {
      GEMINI_API_KEY_100: 'key-100',
      GEMINI_API_KEY_5: 'key-5',
      GEMINI_API_KEY_25: 'key-25',
    },
    '/srv/app',
  )
  expect(config.providers.gemini?.keys).toEqual([
    { label: 'gemini:5', apiKey: 'key-5' },
    { label: 'gemini:25', apiKey: 'key-25' },
    { label: 'gemini:100', apiKey: 'key-100' },
  ])
})

test('GEMINI_API_KEY deduplicates against GEMINI_API_KEY_1', () => {
  const config = loadConfig(
    {
      GEMINI_API_KEY: 'same-key',
      GEMINI_API_KEY_1: 'same-key',
      GEMINI_API_KEY_2: 'key-2',
    },
    '/srv/app',
  )
  expect(config.providers.gemini?.keys).toEqual([
    { label: 'gemini:1', apiKey: 'same-key' },
    { label: 'gemini:2', apiKey: 'key-2' },
  ])
})

test('GEMINI_API_KEYS and numbered secrets keep unique labels', () => {
  const config = loadConfig(
    { GEMINI_API_KEYS: 'key-a,key-b', GEMINI_API_KEY_1: 'key-c' },
    '/srv/app',
  )
  expect(config.providers.gemini?.keys).toEqual([
    { label: 'gemini:1', apiKey: 'key-c' },
    { label: 'gemini:2', apiKey: 'key-a' },
    { label: 'gemini:3', apiKey: 'key-b' },
  ])
})

test('legacy GEMINI_API_KEY beside numbered keys is labelled gemini:default', () => {
  const config = loadConfig(
    { GEMINI_API_KEY: 'legacy', GEMINI_API_KEY_1: 'numbered' },
    '/srv/app',
  )
  expect(config.providers.gemini?.keys).toEqual([
    { label: 'gemini:1', apiKey: 'numbered' },
    { label: 'gemini:default', apiKey: 'legacy' },
  ])
})
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run tests/unit/pipeline-config.test.ts`
Expected: FAIL because only `GEMINI_API_KEY` is read today.

- [ ] **Step 3: Implement the Gemini key pool in `scripts/pipeline/config.ts`**

Replace the single-key block at lines 24–30. Parse in this order so numbered labels are reserved first:

1. Scan `Object.keys(env)` for `/^GEMINI_API_KEY_(\d+)$/`, sort the numeric indices ascending, and add each key with preferred label `gemini:<index>`.
2. Split `GEMINI_API_KEYS` on `/[\r\n,;]+/` and add each part with no preferred label.
3. Add legacy `GEMINI_API_KEY` last, with preferred label `gemini:1` when the pool is empty, otherwise `gemini:default`.

The add helper must trim the key, skip an empty or already-seen value, and push `{ label, apiKey }`. Track used labels; if a preferred label is already taken, allocate the next free `gemini:<n>`. Set `providers.gemini` only when the pool is non-empty, using the first key as `apiKey`, `GEMINI_MODEL || DEFAULT_GEMINI_MODEL` as `model`, and the full pool as `keys`.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run tests/unit/pipeline-config.test.ts`
Expected: PASS, including the existing single-key and model-override tests.

- [ ] **Step 5: Commit**

```bash
git add scripts/pipeline/config.ts tests/unit/pipeline-config.test.ts
git commit -m "feat(pipeline): parse a pool of Gemini API keys"
```

### Task 2: Wire and document the new environment names

**Files:**
- Modify: `.github/workflows/pipeline.yml:30-58`
- Modify: `.env.example:5-7`
- Modify: `docs/runbook.md` (one-time setup and after the Groq multi-key section)

**Interfaces:**
- Consumes: environment names `GEMINI_API_KEYS` and `GEMINI_API_KEY_1` through `GEMINI_API_KEY_20`.
- Produces: the workflow exports those names to `npm run pipeline`; the docs show how to set them.

- [ ] **Step 1: Add the environment entries to the workflow**

In the `Refresh in checkpointed segments` step, add these lines beside the existing `GEMINI_API_KEY` entry:

```yaml
GEMINI_API_KEYS: ${{ secrets.GEMINI_API_KEYS }}
GEMINI_API_KEY_1: ${{ secrets.GEMINI_API_KEY_1 }}
GEMINI_API_KEY_2: ${{ secrets.GEMINI_API_KEY_2 }}
GEMINI_API_KEY_3: ${{ secrets.GEMINI_API_KEY_3 }}
GEMINI_API_KEY_4: ${{ secrets.GEMINI_API_KEY_4 }}
GEMINI_API_KEY_5: ${{ secrets.GEMINI_API_KEY_5 }}
GEMINI_API_KEY_6: ${{ secrets.GEMINI_API_KEY_6 }}
GEMINI_API_KEY_7: ${{ secrets.GEMINI_API_KEY_7 }}
GEMINI_API_KEY_8: ${{ secrets.GEMINI_API_KEY_8 }}
GEMINI_API_KEY_9: ${{ secrets.GEMINI_API_KEY_9 }}
GEMINI_API_KEY_10: ${{ secrets.GEMINI_API_KEY_10 }}
GEMINI_API_KEY_11: ${{ secrets.GEMINI_API_KEY_11 }}
GEMINI_API_KEY_12: ${{ secrets.GEMINI_API_KEY_12 }}
GEMINI_API_KEY_13: ${{ secrets.GEMINI_API_KEY_13 }}
GEMINI_API_KEY_14: ${{ secrets.GEMINI_API_KEY_14 }}
GEMINI_API_KEY_15: ${{ secrets.GEMINI_API_KEY_15 }}
GEMINI_API_KEY_16: ${{ secrets.GEMINI_API_KEY_16 }}
GEMINI_API_KEY_17: ${{ secrets.GEMINI_API_KEY_17 }}
GEMINI_API_KEY_18: ${{ secrets.GEMINI_API_KEY_18 }}
GEMINI_API_KEY_19: ${{ secrets.GEMINI_API_KEY_19 }}
GEMINI_API_KEY_20: ${{ secrets.GEMINI_API_KEY_20 }}
```

- [ ] **Step 2: Document the forms in `.env.example`**

Replace the Gemini block with:

```dotenv
# Google Gemini (default model gemini-2.5-flash)
# Use one of these forms: a delimited GEMINI_API_KEYS, numbered
# GEMINI_API_KEY_1..N, or the legacy single GEMINI_API_KEY.
# GEMINI_API_KEYS=
GEMINI_API_KEY=
# GEMINI_API_KEY_1=
# GEMINI_API_KEY_2=
# GEMINI_MODEL=gemini-2.5-flash
```

- [ ] **Step 3: Update the runbook**

In `docs/runbook.md`:

1. In “One-time setup (owner)”, change the names sentence to include `GEMINI_API_KEYS` and numbered `GEMINI_API_KEY_1..N` alongside the existing names.
2. Add a “Gemini multi-key pool rotation” section after the Groq multi-key section. State that the pipeline accepts a delimited `GEMINI_API_KEYS`, numbered `GEMINI_API_KEY_1..N`, or the legacy single key; the router rotates and cools per key; free-tier quota is per Google Cloud project, so keys from one project do not add quota; and a project may require phone verification before its key works.
3. Include the two setup commands:

```bash
gh secret set GEMINI_API_KEYS --body "key1,key2,key3,key4,key5,key6,key7,key8"
gh secret set GEMINI_API_KEY_1 --body "key1"
```

- [ ] **Step 4: Verify the wiring**

Run:

```bash
grep -n "GEMINI_API" .github/workflows/pipeline.yml
grep -n "GEMINI_API" .env.example
grep -n "Gemini multi-key" docs/runbook.md
```

Expected: the workflow shows `GEMINI_API_KEYS` and numbered entries 1–20; `.env.example` shows the three forms; the runbook shows the new section.

- [ ] **Step 5: Commit**

```bash
git add .github/workflows/pipeline.yml .env.example docs/runbook.md
git commit -m "docs(pipeline): wire and document Gemini key pools"
```

### Task 3: Full gate and PR

**Files:** none.

**Interfaces:**
- Consumes: the changes from Tasks 1 and 2.
- Produces: a passing branch and a merged PR.

- [ ] **Step 1: Run the full local gate**

```bash
npm run typecheck
npm test
npm run eval
npm run build
npm run test:e2e
```

Expected: typecheck 0 errors; all unit tests pass; eval 4/4; build 14 pages; e2e 85 passed, 1 skipped.

- [ ] **Step 2: Confirm the working tree**

Run: `git status --short`
Expected: only the intended files are modified; `new ui/` remains untracked and untouched.

- [ ] **Step 3: Push and open the PR**

```bash
git push -u origin feat/gemini-multi-key
gh pr create --base main --head feat/gemini-multi-key \
  --title "feat(pipeline): support a pool of Gemini API keys" \
  --body "Adds GEMINI_API_KEYS and numbered GEMINI_API_KEY_1..N parsing while keeping the legacy single key. The router already rotates and cools per key. Docs and workflow updated."
```

- [ ] **Step 4: Wait for CI and merge**

```bash
run_id=$(gh run list --branch feat/gemini-multi-key --limit 1 --json databaseId --jq '.[0].databaseId')
gh run watch "$run_id" --exit-status --interval 10
gh pr merge --squash --subject "feat(pipeline): support a pool of Gemini API keys"
```

Expected: CI passes and the PR is merged.
