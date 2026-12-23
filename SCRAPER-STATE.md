# Scraper work — resume file (local note, not part of the site)

Saved: 2026-12-23. Branch: `scraper-direct` (rebased/merged onto `origin/main` f24d151).

## The goal (in one line)

Stop paying an LLM to read pages we already know. Read each known scholarship site with its own
small scraper, and keep the LLM only for finding new opportunities. Same trust rules, same verifier,
no new paid services, no UI change.

## Where things stand

### Already done before this branch
- One share link points to the live site: `https://scholarships-pk.github.io/` → door → working mirror.
- Door tries mirrors in order: `scholarships-pk.pages.dev`, then vercel, then netlify.
- Worker signpost redirects to the door.
- The old square "ledger" style is removed. The published warm/emerald UI is the only UI.
- Scheme catalogue is built and hidden (`noindex`, not in menu/sitemap) until it has 12 official sources.
  It has 7 of 12 right now.
- Source health check script + weekly workflow added.

### Done on this branch (uncommitted)
Inside `scripts/pipeline/scrapers/`:
- `types.ts` — scraper contract: `Scraper`, `ScrapeContext`, `ScrapeResult`, `makeDraft`.
- `text.ts` — shared text helpers (lines, dates, months, money, study levels, sentence, status).
- `evidence.ts` — `Evidence` collector; a fact only enters when its exact quote is on the page.
- `usefp.ts` — USEFP scraper (body after modal "Close", stops before "Our Partners:"/FAQ).
- `hec.ts` — HEC scraper: main page + fixed subpage map per slug, `Page Content` body,
  zero-width stripping, https-only apply URL, explicit status words only.
  Passes 7 tests on NBS, GUSP, corridor, Ehsaas, OSSP, IPHDFP and a synthetic page.
- `csc.ts` — Commonwealth scraper: `Select Page` → `Copyright Notice` body, section headings,
  academic-year label, closing date (year derived from label for day/month dates), £1,712 stipend,
  documents/tips. Passes 4 tests (masters, PhD, shared, synthetic null).
- `chevening.ts` — Chevening country pages: `Chevening in <country>` marker, closed/open status,
  `YYYY-YYYY` label, steps/tips. Returns null on the synthetic single-pass fixture. 2 tests.
- `erasmus.ts` — Erasmus Mundus page: master level, bachelor entry, funding benefits, steps/tips/timeline,
  no cycle dates/apply. Returns null on synthetic. 2 tests.
- `registry.ts` — ordered `SCRAPERS`, lookup by `sourceIds` then host suffix.
- Batch 1 scrapers (17 files): `sef.ts`, `sindheducation.ts`, `iba.ts` (Sukkur NTHP,
  Karachi NTHP, Karachi financial assistance), `habib.ts`, `aku.ts`, `pbm.ts`,
  `fauji.ts`, `dalda.ts`, `pef.ts`, `ihsantrust.ts`, `punjabhec.ts`, `lums.ts`
  (NOP page; financial-aid page returns null), `nust.ts`, `giki.ts`, `nu.ts`.
  NEDUET has no scraper: its page only says "To See the Scholarship List, Click Here."
  so it returns no facts and the model path stays.
- Batch 1 tests (15 files): real fixture + synthetic null page for each scraper; IBA
  covers all three pages, LUMS covers NOP plus the null financial-aid page.
- Batch 2 scrapers (27 files): `turkiye.ts`, `australia.ts`, `hungaricum.ts`, `eiffel.ts`,
  `si.ts`, `romania.ts`, `gates.ts`, `rhodes.ts`, `akf.ts`, `isdb.ts`, `schwarzman.ts`,
  `swiss.ts`, `ireland.ts`, `taiwan.ts`, `worldbank.ts`, `brunei.ts`, `eth.ts`,
  `banting.ts`, `mastercard.ts`, `nl.ts`, `austria.ts`, `poland.ts`, `hongkong.ts`,
  `toronto.ts`, `ubc.ts`, `sydney.ts`, `unsw.ts`. All registered in `registry.ts`.
  Taiwan, Austria, Sydney and UNSW pages are navigation/directory shells with no single
  programme facts; those scrapers claim the source with a minimal draft (title + one
  all-null cycle, no support facts), so existing published data is kept and the model
  path is skipped. Slovak has no scraper (403 to pipeline UA).
- Batch 2 tests (27 files): real fixture + synthetic null page for each scraper.

Config and wiring:
- `PipelineConfig.scrapers: boolean`; `PIPELINE_SCRAPERS` default on; `off`/`false`/`0`/`no` disables;
  invalid throws `ConfigError`.
- `single-pass.ts`: selects scraper before route. Scraper path skips route and extract, gates the
  scraper draft, verifies once, skips repair. Extra scraper fetches are `hostAllowed`, cached, capped
  at 8, added to `pages`/`pageMap`, and counted in `result.fetches`. Null/throw/invalid draft falls
  back to the model path (route runs then).
- `verifier.ts`: `researchProvider` may be `null` (scraper path); verification is then independent and
  has no `same-provider-key` warning.
- Tests added: 102 scraper unit tests across 46 files (4 early + 15 Batch 1 + 27 Batch 2),
  4 single-pass scraper/off tests, config switch test.

### Verification run (2026-12-22, local, after Batch 2)
- `npm run typecheck` (`astro check`): 0 errors.
- `npm test`: 103 files, 694 tests passed (102 scraper tests).
- `npm run eval`: 10 passed, 0 failed.
- `npm run build`: 99 pages built.
- `npm run test:e2e`: 155 passed.
- Gate check: all 17 Batch 1 + 27 Batch 2 fixtures return a draft with 0 dropped support facts.
- Coverage: 75 of 85 active `extract` sources match a scraper (18 Batch 1 + 27 Batch 2 +
  30 from the five early scrapers). Remaining 10: NEDUET (no facts, model path stays) and
  the 9 skipped below.
- Scratch `.tmp-*.ts` files deleted.

## Coverage plan (chosen approach A: per-site scrapers in batches)

Checked 2026-12-22: 55 active `extract` sources sit outside the five existing scrapers.
47 are reachable and usable; 8 are skipped.

### Batch 1 — Pakistani/local + universities (19 sources, 17 hosts)
- SEF Sindh Matric (`sef.org.pk`)
- Sindh Girls Stipend (`sindheducation.gov.pk`)
- IBA Sukkur NTHP (`iba-suk.edu.pk`)
- IBA Karachi NTHP + Financial Assistance (`iba.edu.pk`, two pages)
- NED University scholarships (`neduet.edu.pk`)
- Habib University student finance (`habib.edu.pk`)
- AKU financial assistance (`aku.edu`)
- PBM education assistance (`pbm.gov.pk`)
- Fauji Foundation stipends (`fauji.org.pk`)
- Dalda Foundation (`daldafoundation.pk`)
- PEF financial assistance (`thepef.com`)
- Ihsan Trust (`ihsantrust.org`)
- Punjab Honhaar (`punjabhec.gov.pk`)
- LUMS NOP + Financial Aid (`lums.edu.pk`, two pages)
- NUST need-based aid (`nust.edu.pk`)
- GIKI scholarships (`giki.edu.pk`)
- FAST/NU financial aid (`nu.edu.pk`)

### Batch 2 — international (28 sources)
Turkiye Burslari, Australia Awards Pakistan, Stipendium Hungaricum, Campus France
(Eiffel), Swedish Institute, Romanian Government, Gates Cambridge, Rhodes Pakistan,
AKF International, IsDB, Schwarzman, Swiss Government, Government of Ireland,
Taiwan ICDF, World Bank JJ/WBGSP, Brunei Government, ETH Zurich ESOP, Banting,
Mastercard Foundation, Slovak Republic, NL Scholarship, Austria (grants.at),
Poland NAWA, Hong Kong PhD, UToronto Pearson, UBC International, Sydney, UNSW.

### Skipped (9)
- `seef.sindh.gov.pk` (Sindh Endowment) — TLS fails on this network
- `peef.org.pk` (2 sources) — TLS fails on this network
- Knight-Hennessy (Stanford) — no response
- Melbourne — HTTP 403
- NUS — empty shell page
- KAUST — HTTP 404
- DAAD — redirects to an interim page (also 503 to pipeline UA)
- Slovak (`www.stipendia.sk/en/`) — HTTP 403 to pipeline UA (200 only to a browser UA)

### Per-site contract
- One scraper file per host/family, registered in `registry.ts` (source id when a host
  carries several programs, else host suffix).
- Returns `ProgramDraft` + `SupportFact[]` with exact quotes; returns null when the page
  does not match, so the model path can run.
- Fields: title, provider, study levels, cycle label/status/deadline, funding,
  eligibility, apply URL (https only, only when status is open/upcoming), steps,
  documents, tips, benefits. Missing values stay null; never invented.
- Fixture in `tests/fixtures/scrapers/<name>/` and a unit test (real page + null on an
  unrelated page). Extra fetches only on the same official host, through the existing
  bounded `ctx.fetch`.
- Verifier runs once as usual; repair skipped for scraper drafts.

### Order and checks
1. Batch 1 (19 sources) — done: 17 scrapers cover 18 sources; NEDUET page has no facts and
   stays on the model path. All local checks green.
2. Batch 2 (28 sources) — done: 27 scrapers cover 27 sources; Slovak blocked (403).
   All local checks green, including `npm run test:e2e`.
3. Report coverage: sources matched, AI calls saved, skipped list.
4. Commit only when the user asks; branch stays `scraper-direct`.

### Out of scope for this plan
41 `monitor` sources with no published program (university homepages, Sindh department
homepages, etc.). They are watch-only registry entries, not extracted; turning them into
extract sources needs a real program page chosen first.

## Fixed after the first live run (2026-12-23)

- Zero-passed-field bug in `orchestrator.ts`: when the verifier passed no field and the
  session read an official page, the old fallback published the draft as unverified even
  for an existing program, wiping stored facts (Sydney and Taiwan ICDF lost fields,
  Sydney was downgraded verified → unverified). The fallback now applies only when
  `existing === null`; existing programs keep stored facts, and an unverified seed only
  overrides when at least one field passed. Regression test added in
  `tests/unit/pipeline-orchestrator.test.ts` using the Sydney fixture.
- Eligibility: `"all countries"` was not recognized as a global nationality string, so
  Türkiye Bursları failed its eligibility test after the refresh; added to the global
  nature set in `src/lib/eligibility.ts`.
- E2E: the upcoming-opening-date test picked the first upcoming pill, but the upcoming
  list is now larger than page 1 and most providers list no opening date. The test now
  targets the Swedish Institute card (`?cycle=upcoming&q=Swedish`).

## Verification run (2026-12-23, local, fixed code)

- `npm run typecheck`: 0 errors.
- `npm test`: 103 files, 695 tests passed.
- `npm run eval`: 10 passed.
- `npm run build`: 99 pages.
- `npm run test:e2e`: 154 passed, 1 skipped (155 total).
- Live pipeline (`./scripts/run-pipeline-full.sh --profile boost --seed-scope all
  --max-seeds 85 --force-research --no-discovery --no-commit --concurrency 4 --no-checks`):
  85 checked, 53 published, 32 held/skipped, 0 failed, 70 provider calls,
  205,877 tokens. 46 of 53 updated programs went through the direct scraper path (one
  verifier call each) and 7 used the model path (NEDUET, HEC PM youth, LUMS, USEFP CCI,
  Stanford, KAUST, NUS). Audit of all 53 changed program files showed 0 data-loss or
  regression cases. Generated data was reverted before committing; CI/pipeline owns
  published data.

## Remaining before merge

1. Commit the scraper code, tests, fixtures and doc updates on `scraper-direct`, then
   push `HEAD:main` after fetching `origin/main` (user authorized on 2026-12-23).
2. After merge: 75 of 85 active `extract` sources match a scraper; 10 unmatched =
   NEDUET (no facts, model path stays) and the 9 skipped below.
3. After scraper work: go back to finding official sources for the scheme catalogue
   (needs 5 more to reach the 12-source gate).

## Rules to keep
- Do not commit or push without the user asking. Branch stays `scraper-direct`.
- Only official sources count as proof. No invented facts. Missing deadline says "Not listed",
  missing amount says "Not confirmed".
- No new paid providers, no new dependencies unless asked.
- UI is not touched in this work.
- User wants short, plain, non-developer replies.
- Keep existing tests passing; the old LLM path must still work when a scraper is off or returns null.
- Local scratch scripts must live in the repo (e.g. `.tmp-*.ts`) and be deleted after.
- `npx tsx -e` needs top-level await wrapped in `(async () => { ... })()`.
- `fetchText` text starts with a leading `<!DOCTYPE ...>` line; observations carry `text` and `title`, no HTML.
- Verifier/gate stays. Repair is skipped only for scraper drafts.
- Fixtures live in `tests/fixtures/scrapers/` (HEC, CSC, Chevening, Erasmus, Batch 1 and
  Batch 2 directories; Slovak has no fixture).
