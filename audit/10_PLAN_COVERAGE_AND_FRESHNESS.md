# Plan — coverage & freshness (P4 → P1/P2 → P3-D)

Branch: `feat/coverage-and-freshness`
Source analysis: `audit/09_SENIOR_REVIEW_DAILY_RUN_AND_COVERAGE.md`

Gate after every slice (AGENTS.md §8): `npm run typecheck && npm test && npm run build && npm run test:e2e` and `npm run eval`. Screenshots via `npm run design:shots` only if UI changes (none expected here).

## Slice 1 — P4: re-check promoted programs (pure correctness)
- [ ] `sources.ts`: add `loadSourcesWithDiscovered(registryPath, discoveredPath)` that merges curated + discovered, curated wins on duplicate sourceId.
- [ ] `sources.ts`: add `writeDiscoveredSource(discoveredPath, source)` (atomic, dedupe by sourceId, schema-validated).
- [ ] `config.ts`: add `discoveredSourcesPath` = `pipeline/discovered-sources.json`.
- [ ] `route.ts`: on promote → program, also write/merge a discovered source (mode `extract`, programId set).
- [ ] `.gitignore`: do NOT ignore it (committed so the daily run re-checks); but it is machine-owned.
- [ ] tests: merge precedence, write+dedupe, round-trip.
- [ ] run full gate.

## Slice 2 — P1/P2: vision extraction for images & scanned PDFs
- [ ] `fetch.ts`: allow `image/*`; return bytes + a flag when content is an image or a PDF with no text layer.
- [ ] `providers/*`: vision-capable request path (Gemini `generateContent` with inline image part).
- [ ] `extract.ts`: `extractImageScholarship` → same `Extraction` schema; evidence = transcription.
- [ ] trust: documented variant — transcription evidence confirmed by a 2nd vision model + plausibility; labelled, never silently a text quote.
- [ ] eval fixture: one real image-only source.
- [ ] run full gate.

## Slice 3 — P3-D: prefer public announcement over login/portal root
- [ ] discovery scoring: boost public notice URLs, demote login/portal roots.
- [ ] repoint monitor sources at public notice URLs where known.
- [ ] tests + full gate.

## Notes
- Stray `pipeline/sources.json` change (emjm/commonwealth aliases) stashed, not mine — flag to owner.
- `build/` and `audit/` are untracked prior-session scratch.