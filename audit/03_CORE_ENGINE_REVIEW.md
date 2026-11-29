# 03 · Core engine review

## Problem in abstract terms
Incrementally re-check a set of official pages, extract structured facts with an LLM, accept a fact
only if it is (a) quoted verbatim on the page, (b) internally plausible, and (c) confirmed by a second
independent model, then merge conservatively into versioned JSON and publish with a deterministic trust
stamp. Discovery is a bounded, budgeted review queue that can promote a lead to a program or reject it.

## Current design (keep)
Pipeline stages (`scripts/pipeline/run.ts`):
1. robots → fetch (timeout, bounded retry, content hash) → skip unchanged.
2. extract (chunked for long pages) → zod parse → deterministic `validateExtraction`.
3. repair once on validation failure.
4. `verifyExtraction`: deterministic gates first (quote-on-page, `quoteSupportsDate`,
   `isPlausibleDeadline`, `isAllowedApplyUrl`), then a *different* provider confirms.
5. `mergeExtraction`: verified wins; provisional never overwrites verified; identity stable.
6. atomic write (tmp+rename); trust stamp via `assessTrust` (additive factors + gates G1–G6).

## Why this is the right shape
- **Correctness**: the deterministic gates are the real trust boundary; the model only proposes. A
  high score can never lift a fact above its evidence (`weakerBand`, gates cap the band).
- **Testability**: every stage is a pure function with injected `fetch`/`now`/`sleep`; 30+ unit tests
  and a golden-fixture eval replay real model output through the real code.
- **Operability**: checkpointed state, per-source health + backoff, provider key pools with cooldowns,
  quota-aware router, dry-run, resumable runs.
- **Cost**: only changed pages hit the model; search is budget-capped and cached.

## Minimum-work comparison
Least work = fetch changed pages, extract once, verify only claimed core fields, merge. The code does
exactly this (hash short-circuit, per-field verify, chunk only >20k chars). No obvious waste.

## Alternatives considered
- Single-model extract+publish: rejected — no independent confirmation, fails the trust promise.
- Human approval gate: rejected by design (no human step; deterministic score decides).
- Embedding trust in the model: rejected — non-deterministic, unauditable.

## Verdict
**Keep.** The engine is the strongest part of the project. Incremental improvements only (dead-letter
permanent fetch failures; a fresh `--live` run to re-verify under the fixed model). No rewrite.

## Trust-gate sequence (simplified)
```
fetch → hash? skip : extract → zod → validate (quote∈page, date plausible, host allowed)
      → repair? → verify (2nd provider) → merge (verified>provisional) → assessTrust → publish|lead|reject
```