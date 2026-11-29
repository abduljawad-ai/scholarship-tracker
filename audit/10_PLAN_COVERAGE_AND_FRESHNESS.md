# Plan — coverage & freshness (P4 → P1/P2 → P3-D) — AS BUILT

Branch: `feat/coverage-and-freshness`
Source analysis: `audit/09_SENIOR_REVIEW_DAILY_RUN_AND_COVERAGE.md`
Status: all three slices shipped, full gate green.

Gate (final): typecheck 0/0/0 · 320 unit · eval 4/4 · 18-page build · 100 e2e (1 skip).

## Slice 1 — P4: re-check promoted programs — DONE (d1cdd44)
- [x] `sources.ts`: `loadSourcesWithDiscovered()` (curated wins) + `writeDiscoveredSource()` (atomic, validated).
- [x] `config.ts`: `discoveredSourcesPath` = `pipeline/discovered-sources.json`.
- [x] `route.ts`: on promote, write `auto-<programId>` extract source.
- [x] `run.ts`: load merged registry.
- [x] tests: overlay absent/adds/curated-wins/replace/reject + route writes overlay.
- As built: sourceId is `auto-<programId>` (not candidate.sourceId) to avoid "search" collisions.

## Slice 2 — P1/P2: vision extraction — DONE (9b52807)
- [x] `fetch.ts`: allow JPEG/PNG/WebP; base64 on snapshot; scanned PDF (empty text) keeps bytes.
- [x] types: `AiRequest.image`, `PageSnapshot.image`, `extract-image`/`verify-image` tasks.
- [x] providers: Gemini inlineData part; Cloudflare base64 data URL.
- [x] `extract-image.ts`: extract → drop implausible dates/non-https → confirm each core field with a 2nd vision model.
- [x] `run.ts`: vision branch; images skip the text length guard.
- [x] prompts: extract-image.md, verify-image.md.
- [x] runbook: vision trust variant documented.
- [x] tests: extract-image (5), fetch (3), run-level image path (1).
- As built: vision path does its own verify, so it does NOT also run text verifyExtraction.

## Slice 3 — P3-D: prefer public notice over login/portal root — DONE (6227c77)
- [x] `discover.ts` scoreFrontier: +20 public notice, -30 bare portal root.
- [x] `run.ts`: warn once per bare-root discovery monitor source.
- [x] runbook: monitor-root caveat.
- [x] tests: scoring + run advisory.
- As built: did NOT repoint sources (would require inventing URLs — forbidden). Warning + scoring only.

## Notes / handover
- Stray `pipeline/sources.json` change (emjm/commonwealth discovery aliases) stashed, not mine — `git stash list`.
- `build/` and `audit/` are untracked prior-session scratch.
- Not done (deliberate): storing portal session cookies (rejected — trust/security/ToS).
- Next: owner triggers a live run; watch for vision warnings on image-only sources.