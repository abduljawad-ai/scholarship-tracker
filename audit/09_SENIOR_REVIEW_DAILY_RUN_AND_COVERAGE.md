# Senior review — the daily run, its order, and the coverage gap

Owner: incoming senior engineer
Date: 2026-11-29
Scope: `scripts/pipeline/**`, `.github/workflows/pipeline.yml`, `src/lib/selectors.ts`,
`pipeline/sources.json`, real run reports in `pipeline/runs/`, live data in `src/data/`.

This is an independent review. It agrees with `audit/00–08` that the trust engine is
well built, and it goes past that audit on one axis the audit did not test: **what the
robot can actually see.** The short version: the engine is trustworthy, but it is
partly blind, and one class of blindness covers a large share of real Pakistani
scholarships.

---

## 1. What the system is, in one page

A static Astro site (`src/`) plus a Node robot (`scripts/pipeline/`) that runs daily on
GitHub Actions and commits JSON to `src/data/`. No database, no server, no account. The
robot's only job is to turn official pages into `src/data/programs/*.json` (verified
listings) and `src/data/leads/*.json` (pointers), each stamped with a deterministic trust
score. The site renders whatever is in `src/data/`; it never calls a model.

The trust promise is the product: **no fact is published without a verbatim quote from an
official page, a plausibility check, and a second independent model agreeing.** That
promise is kept by code, not by policy — and that is the strongest thing here.

---

## 2. The daily run: exact order, and why each step sits where it does

Verified by reading `run.ts` top to bottom and cross-checking the 2026-11-29 run reports.

```
main.ts
  └─ loadConfig(env)            # providers + key pools + search budgets + routing table
  └─ if no AI provider: exit 0  # a run with no keys changes nothing (safe default)
  └─ runPipeline(...)

runPipeline:
  PHASE A — KNOWN PAGES (the registry walk)   [run.ts ~L277–548]
    1. loadSources(registry)      # 32 sources; 25 monitor, 7 extract, 9 with programId
    2. build queue from sources  # skip items already 'published' or 'dead' in state
    3. SORT: monitor sources FIRST, extract sources second
         WHY: monitor needs no model. If every provider is out of quota, the free
         hash-and-flag work still happens. Free work must not be hostage to paid work.
    4. per item, in order:
         robots.txt allow?      → no  → mark dead, skip            (never crawl disallowed)
         fetch (timeout, retry, hash)
         hash unchanged?        → yes → mark published, skip        (no model call = no cost)
         monitor mode?          → yes → store hash; if changed → "review needed"; done
         text < 400 chars or shrank >60%?  → suspicious, fail item  (login page / error page guard)
         extract (chunk >20k)   → zod parse → deterministic validateExtraction
         validate failed?       → repair ONCE → re-validate → else fail item
         verifyExtraction: deterministic gates FIRST, then a DIFFERENT provider
         mergeExtraction: verified wins; provisional never overwrites verified
         atomic write (tmp+rename); mark published
    5. provider exhausted mid-run → pause, leave item pending, break   (resumable)

  PHASE B — DISCOVERY (only if Phase A did not pause and was not a total failure) [L549–598]
    6. runDiscovery: sitemaps + RSS + index pages → deterministic URL scoring → fetch a
       bounded slice → model classifies in batches → candidates queue (NEVER publishes)
    7. runSearchDiscovery: Brave/Exa/Tavily → official hits fetched+classified,
       aggregators followed to their official link, reputable bodies → leads
         guarded by a 20h frequency gate + 2h retry backoff (so 10 segments ≠ a month
         of Brave credit in a day)

  PHASE C — ROUTING (independent of discovery; drains the queue even on --no-discovery) [L600–649]
    8. routeCandidates: each pending candidate → assessTrust → exactly one of
         program (official host + every core fact quoted + 2nd provider + score ≥ 80)
         lead   (reputable but unconfirmed)
         reject (aggregator / unknown / scam / < 35)
       promoted lead→program is written; the matching lead is retired from the shelf

  PHASE D — FINALIZE [L651–672]
    9. status = complete only if checked>0 and no failures and nothing unhealthy
   10. if --live AND clean → setRunStatusLive() flips the site banner from sample→live
   11. write report to pipeline/runs/
```

**Is the order correct? Yes, with one exception (Problem 4).** The sequence
free-work-first, model-work-second, discovery-last, route-Independently is right: it
minimises cost, survives provider outages, and keeps discovery from ever publishing
unvetted data. The exception is that a program the robot *discovers and promotes* is
never added back to the registry, so Phase A never re-checks it (Problem 4).

### How it "looks for updates"
Content hash per `(sourceId, url)`. Same hash → skip. This is the whole update-detection
mechanism, and it is correct and cheap. The weakness is upstream: if the content is an
image or behind a login, the hash changes but the *text* the model sees is empty or a
login form (Problems 1–3).

### How it "searches for new opportunities"
Two surfaces, both feeding a review queue, never publishing directly:
deterministic surface crawl (sitemap/RSS/index, scored by URL keywords) + paid search
(Brave/Exa/Tavily). Both are budget-capped and cached. This is well designed.

### How it "feeds the LLM"
Text only. `htmlToText` (node-html-parser) or `pdfToText` (unpdf). The prompt is
strict JSON, temperature 0, with a repair pass. **Images are never fed to anything**
(Problem 1). PDFs that are scanned images produce empty text (Problem 2).

### How it "manages" state
`pipeline/state.json` (committed): per-item checkpoints, per-source health + backoff,
per-provider/per-key call counts + cooldowns, discovery seen-URLs + queries, search
usage + cache. Immutable updates, atomic writes, resumable runs. This is genuinely good
operational engineering.

---

## 3. The problems, ranked

No S0/S1. The trust engine is sound. The problems are about **coverage and freshness**,
which is exactly what a scholarship *guide* lives or dies on.

### P1 (headline, from your tip) — Images and screenshots are invisible
`fetch.ts` `ALLOWED_TEXT_TYPES` has no `image/*`. `html.ts` drops `<img>` and keeps only
`figcaption`. A scholarship whose only announcement is a JPEG/PNG poster — extremely
common for Pakistani federal/provincial schemes and university notices — produces a page
with almost no text. The run then either flags it "suspicious" (<400 chars) or extracts
nothing. **The robot is blind to an entire, high-value class of opportunities.**

### P2 — Scanned / image-only PDFs are empty
`unpdf` extracts a real text layer. A scanned form or a photographed notice has no text
layer, so `pdfToText` returns "" and the item fails the 400-char guard. Same root cause
as P1 (raster content), same fix family.

### P3 — Login-gated portals (your other example)
University merit/fee portals, HEC e-portal, some gov sites: the *application* is behind a
login. Fetch returns a sign-in page → `pageKind: unknown` → rejected, or the source is
monitor-only and just hashes the login page forever. The robot can never read the
eligibility/deadline that lives behind the gate. Note 25 of 32 sources are already
monitor-only — many are exactly these portals.

### P4 — Promoted programs are never re-checked (freshness bug)
`route.ts` writes a new program file when a lead is promoted, but **nothing writes
`sources.json`.** Phase A builds its queue from `sources.json` only. So a
robot-discovered program is published once and then frozen — its deadline can go stale
forever and the daily run will never notice. This directly undermines the "last verified"
promise for the most *new* listings (the ones a student most wants to trust).

### P5 — Verification is single-shot per fact under model churn
Already mitigated (verifier pool gemini→cloudflare, per-key cooldowns, warnings). The
2026-11-29 report shows the second provider failing on "high demand" and the fact staying
provisional — correct behaviour, but it means a busy day silently lowers quality. Acceptable; monitor.

### P6 — Minor: state growth
`state.json` is 127 KB and grows (seen-URLs, queries). Bounded in practice by the 90-day
candidate prune and 7-day cache prune, but `discovery.seenUrls`/`queries` have no prune.
Low urgency.

---

## 4. Solution variants, scored, iterated

Scored 1–5 (5 best) on: **Trust** (does it keep the no-quote-no-fact promise),
**Coverage** (does it see the opportunity), **Cost**, **Simplicity**, **Risk**
(5 = low risk), **Reversible**. Weighted toward Trust and Coverage because this is a
trust product.

### P1+P2 — reading images and scanned PDFs

| Variant | Trust | Coverage | Cost | Simple | Risk | Rev | Weighted | Verdict |
|---|---|---|---|---|---|---|---|---|
| A. Tesseract.js local OCR | 4 | 3 | 5 | 3 | 4 | 5 | 3.9 | weak on layout/Urdu, heavy dep |
| B. Vision LLM on the image/PDF page | 5 | 5 | 3 | 4 | 4 | 5 | **4.5** | Gemini keys already exist; outputs JSON directly |
| C. Hybrid OCR→vision fallback | 4 | 5 | 4 | 2 | 3 | 4 | 3.8 | best long-term, two code paths now |
| D. Do nothing (monitor only) | 5 | 1 | 5 | 5 | 5 | 5 | 3.6 | blind; fails the mission |

**Iteration 1 → pick B.** It reuses the Gemini key pool and the existing JSON-contract
pattern; the model already reads Urdu/English and complex layouts. Cost is bounded because
images are rare relative to HTML and only *changed* images are sent.

**Iteration 2 (re-score B against P2):** a scanned PDF is just images inside a PDF. Reuse
the same vision call by rendering empty-text PDF pages to images. This makes B cover P1 and
P2 with one mechanism. B stays the pick; C is the future optimisation if token cost shows up.

**Decision: B, implemented as one new task `extract-image` that takes image bytes (or a
rendered PDF page) and returns the same `Extraction` schema.** The deterministic gates
(quote-on-page, date plausibility, host allow-list) still run afterward — but with a new
twist: for an image there is no page *text* to quote against, so the "quote" becomes the
model's transcription and the gate becomes "the transcription is internally consistent +
the deadline is plausible + a second *vision* model agrees." That is a real, defensible
change to the trust model and must be documented as such.

### P3 — login-gated portals

| Variant | Trust | Coverage | Cost | Simple | Risk | Rev | Weighted | Verdict |
|---|---|---|---|---|---|---|---|---|
| A. Monitor + "review needed" (current) | 5 | 1 | 5 | 5 | 5 | 5 | 3.9 | safe, blind |
| B. Find the public JSON API behind the portal | 4 | 4 | 4 | 3 | 4 | 4 | 3.9 | many portals expose one |
| C. Store operator session cookies, fetch authenticated | 2 | 5 | 3 | 2 | 1 | 3 | 2.6 | credential storage + ToS + expiry |
| D. Discover the public announcement page the portal links to | 5 | 4 | 4 | 4 | 4 | 5 | **4.4** | the notice is usually public even when apply is gated |

**Iteration 1 → C is rejected outright.** A site whose entire value is "trustworthy, no
tracking" cannot store students' or operators' session tokens. The security and ToS
liability is unacceptable and the trust cost is fatal.

**Iteration 2 → pick D, with B as a targeted follow-up.** The key insight: the
*application* is gated, but the *announcement* (eligibility, deadline, how to apply) is
almost always published on a public page or notice. Discovery (Phase B) already finds and
scores index/sitemap URLs — it should be tuned to prefer the public notice over the
login page, and monitor sources should point at the notice URL, not the portal root.

**Decision: D now (config + discovery scoring), B opportunistically (per-portal, when a
public endpoint is found). Never C.**

### P4 — re-check promoted programs

| Variant | Trust | Coverage | Cost | Simple | Risk | Rev | Weighted | Verdict |
|---|---|---|---|---|---|---|---|---|
| A. Append to sources.json on promote | 4 | 5 | 5 | 3 | 3 | 3 | 3.9 | mutates hand-curated registry |
| B. Separate discovered-sources.json merged at load | 5 | 5 | 5 | 4 | 4 | 5 | **4.7** | registry stays curated; auto-sources isolated |
| C. Leave frozen | 5 | 1 | 5 | 5 | 5 | 5 | 3.6 | silent staleness |

**Decision: B.** `loadSources` merges `sources.json` + `discovered-sources.json`
(auto-generated, gitignored-or-committed separately). Promoted programs get a discovered
source entry so Phase A re-checks them daily. Trust is preserved because the file is
clearly machine-owned and reviewable.

---

## 5. Final recommended design (the "correct order" after fixes)

```
PHASE A (known pages): monitor-first, then extract — UNCHANGED
   + NEW: extract-image task when content-type is image/* or a PDF has no text layer
   + NEW: loadSources merges curated + discovered sources (P4 fix)

PHASE B (discovery): surface crawl + search — UNCHANGED
   + TUNED: prefer public announcement URLs over login/portal roots (P3-D)

PHASE C (routing): assessTrust → program/lead/reject — UNCHANGED
   + NEW: on promote, write a discovered-source entry (P4 fix)

PHASE D (finalize): UNCHANGED
```

Nothing in the trust core changes except the one documented, defensible extension: an
image has no text to quote, so its evidence is a *transcription* confirmed by a second
vision model and a plausibility gate, and it is labelled accordingly (never silently
treated as a text quote).

---

## 6. What I would do Monday, in order

1. **P4 fix first** (smallest, pure correctness): merge a discovered-sources file so
   promoted programs are re-checked. + test. ~half a day.
2. **P1/P2 vision extraction**: new `extract-image` task behind the existing
   `Extraction` schema + a documented trust variant for transcription evidence. Start with
   one real image-only source as the eval fixture. ~2 days.
3. **P3-D discovery tuning + repoint monitor sources** at public notice URLs. ~half a day.
4. Leave P5/P6 on the monitor list.

Each ships behind the existing eval harness (golden fixtures) and the full
typecheck/test/build/e2e gate, exactly as `AGENTS.md` §8 requires.