# 05 · Scenarios and risks

## Scenario matrix (core engine + high-impact paths)
| Scenario | Result | Evidence |
| --- | --- | --- |
| Page unchanged (hash match) | Handled — skip, no model call | run.ts:366 |
| Page shorter than 400 chars / shrinks >60% | Handled — flagged suspicious, no publish | run.ts:407 |
| robots.txt disallows | Handled — item dead, no fetch | run.ts:320 |
| Provider quota exhausted mid-run | Handled — pause, resume next run | router.ts + run.ts:522 |
| All providers exhausted at start | Handled — exit 0, no writes | main.ts:59 |
| Extractor quote not on page | Handled — deterministic reject + repair | extract.ts:489 |
| Deadline implausible / >3y out | Handled — dropped, stays provisional | verify-extraction.ts:68 |
| Apply host not official / redirect off-host | Handled — provisional, no Apply | urls.ts:88 |
| Second provider unavailable | Handled — fact stays provisional, warning | run.ts:469 |
| Malformed model JSON | Handled — repair once, then fail item | extract.ts:380 |
| Corrupt localStorage / bad backup code | Handled — empty state / error, no crash | tracker.ts:96,161 |
| No-JS visitor | Handled — server-rendered cards + noscript notes | index.astro:226 |
| 2,000 listings | Handled — index < 300 KB gzipped (test) | index-size.test.ts |
| Reduced-motion + Find action | **Mishandled → fixed** (F-3) | home.ts:354 |

## Assumption register
- Network up during a run — MEDIUM (handled by retries/backoff).
- Model output is JSON — MEDIUM (zod + repair).
- `run-status.json` reflects a clean run — HIGH (gated on `--live` + clean).
- Node 24 available in CI/prod — HIGH (pinned).

## Time-bomb scan
- gemini-2.5-flash: shut down for new users; **already migrated** to 3.8. Monitor 3.8 EOL.
- Gemini 2.5 general shutdown 2026-12-01 (routing) — not used by default now.
- TypeScript 7 major available — not a bomb, an upgrade path.
- No hard-coded years in logic; dates are data-driven. No 2038/overflow paths (32-bit not used).
- Web target: no Play 16 KB / target-API concerns (those are Android-native).

## Risk register (top)
1. Stale verification under broken model (F-4) — LOW likelihood now, MEDIUM impact → fresh run.
2. Model-line churn — MEDIUM likelihood, MEDIUM impact → pin + monitor deprecations page.
3. Permanent fetch failures churn (F-5) — LOW impact (bounded) → roadmap dead-letter.