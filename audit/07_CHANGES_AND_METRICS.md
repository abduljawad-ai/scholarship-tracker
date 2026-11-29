# 07 · Changes and metrics

## Baseline (main @ e4e8221, before changes)
| Metric | Value |
| --- | --- |
| typecheck | 0 errors / 0 warnings (121 files) |
| unit tests | 302 passed (31 files) |
| build | 18 pages, ~5.3s |
| e2e | 100 passed, 1 skipped (conditional) |
| eval | 4/4 fixtures |
| npm audit | 0 vulnerabilities |
| outdated | typescript 6.0.3 → 7.0.2 only |

## Changes on audit/2026-11-29 (all verified, behavior-preserving except noted)
1. **README status** (F-1) — describe the live pipeline + sample/live banner contract.
2. **.env.example model** (F-2) — gemini-2.5-flash → gemini-3.8-flash.
3. **Reduced-motion scroll** (F-3) — `home.ts` Find action uses `behavior: auto` under reduced motion.
4. **Dead-letter permanent fetch failures** (F-5) — `run.ts`: 404/410/451 → dead after attempt budget;
   `state.ts`: carry `dead` items across runs so the budget sticks. + regression test.
5. **Shared default level** (F-6) — `DEFAULT_CURRENT_LEVEL` constant used by home.ts + ListingCard
   (removes the hardcoded 'bachelor' and keeps no-JS badge consistent with the default).
6. **SHA-pinned CI actions** (F-7) — checkout/setup-node/upload-artifact pinned to commit SHAs.
7. **npm audit gate** (F-7) — CI fails on high+ advisories.
8. **About wording** (F-10) — removed the "AI assistant when it becomes available" promise.
9. **TypeScript 7** (W-8) — TRIAL BLOCKED: `astro check` rejects TS 7.0 ("install TypeScript 6").
   Reverted; node_modules restored to 6.0.3; package.json/lock unchanged. Needs @astrojs/ts-content-mapper
   or TS 7.1+ tooling before it can be adopted.

## Before → after
| Check | Before | After |
| --- | --- | --- |
| typecheck | 0 err | 0 err |
| unit | 302 pass | 303 pass (+1 dead-letter test) |
| build | ok | ok |
| e2e | 100 pass/1 skip | 100 pass/1 skip |
| eval | 4/4 | 4/4 |
| npm audit | 0 | 0 |

No public API, schema, or data format changed. The only behavior changes: reduced-motion users get an
instant scroll; permanently-gone pages (404/410/451) stop being retried after the attempt budget.