# Discovery, trust scoring, and auto-publish — draft design

Date: 2026-11-29
Status: **superseded by `2026-12-01-agentic-parallel-pipeline-design.md`.** The trust
score, the evidence-quote publish gate, the verified/provisional decision, and batch
verification were removed. Routing is now host-based, each scholarship is researched by
its own agent and verified per scholarship, and a program carries one page-level source
list. Kept for history only; do not implement from this file.
Scope: how the robot finds scholarships beyond the nine configured sources, how it scores them, and what it is allowed to publish automatically.

## 1. What is actually true today

Verified in the repository on 2026-11-29:

- 9 published programs, 9 registry sources (7 with `discovery: true`, 1 archived), 7 candidates in `pipeline/candidates.json`, all `pending-review`.
- `scripts/pipeline/discover.ts` does **not** search the open web. It reads index pages, sitemaps, and RSS feeds of sources already in `pipeline/sources.json`. The AI "queries" are keyword filters over links found on those pages (`scoreFrontier` → `queryTerms`).
- The last discovery run fetched 0 pages, accepted 0 candidates, and stopped with `no-new-urls`. `pipeline/state.json` holds 56 seen URLs, so every run finds the same links.
- New programs are never published automatically. `docs/runbook.md` says a human must add the source and the program file.
- Verification routing already excludes the extractor: `verify` → `gemini`, `cloudflare` (`scripts/pipeline/config.ts`). But the live workflow only exports `GEMINI_API_KEY`, so the pool parsing committed on `feat/gemini-multi-key` (`d231ab6`) is not used by the robot yet.
- The UI gates already exist and are correct: `canApply()` requires an open/upcoming cycle with a verified apply URL; `formatDeadline()` prints "Deadline not confirmed — check official page" for anything not `verified`; the listing page computes `needsCheck()` from `confidence` and every per-field status.
- The data model already stores per-field verification (`deadline`, `applyUrl`, `funding`, `eligibility`), each `verified | provisional | unverified`.

So the gap is upstream, not in the rendering. The robot cannot find enough official pages, and it cannot verify what it finds.

## 2. Decisions already taken by the operator

- Auto-publish is approved, with a visible trust score and stamp rather than one opaque AI number.
- Exa keys are supplied by consenting account owners, to be used **within each account's own limit**. The design treats each key as its own quota; it never exceeds one account's limit and does not disguise the caller.
- One Brave account and one Tavily account.
- No social-platform APIs. Social posts are pointers to an official page, never evidence.

## 3. Goals and non-goals

Goals:

1. Find official scholarship pages that are not in the current registry.
2. Keep every published fact tied to a quote from the page that owns it.
3. Publish new items automatically, with a stamp that never overstates what is known.
4. Keep the main listing trustworthy: an official source is the floor for entry.
5. Spend the free quotas predictably, not in one afternoon.

Non-goals:

- Scraping social networks or buying Google result pages.
- Bypassing HTTP 403, robots.txt, or a provider's quota.
- Letting a search snippet, an aggregator, or an AI summary become a published fact.
- Guaranteeing volume. A correct filter will reject most leads.

## 4. Pipeline shape

```
search + registry surfaces
        ↓
candidate URLs  ──►  fetch (robots, timeout, hash)
        ↓
extraction (AI, exact quotes)
        ↓
enrichment (official pages/PDFs, Wayback; third-party only corroborates)
        ↓
verification (second provider, extractor excluded)
        ↓
trust score + hard gates
        ↓
main listing (official quote)  |  /leads (no official source)  |  reject
        ↓
daily monitoring of published programs
```

## 5. Search layer

New module `scripts/pipeline/search/`:

| File | Responsibility |
| --- | --- |
| `types.ts` | `SearchProvider`, `SearchQuery`, `SearchResult`, `SearchUsage` |
| `brave.ts` | `GET https://api.search.brave.com/res/v1/web/search`, `X-Subscription-Token` |
| `exa.ts` | `POST https://api.exa.ai/search`; `POST https://api.exa.ai/contents` for page text |
| `tavily.ts` | `POST https://api.tavily.com/search`; `/extract` as fallback |
| `pool.ts` | key parsing, per-key cooldown, round-robin |
| `index.ts` | `searchAll()`, dedupe, authority classification, budget enforcement |

Environment names:

```text
BRAVE_API_KEY
EXA_API_KEYS            # comma/semicolon/newline separated
EXA_API_KEY_1..N        # numbered, same pattern as Gemini/Groq
TAVILY_API_KEY
```

The Gemini/Groq key-pool parser in `config.ts` is already duplicated twice. Factor it into one `parseKeyPool()` helper and use it for Exa too. Tests cover gaps, dedupe, labels, and the legacy single key.

Rules:

- **Per-key cooldown, persisted in `pipeline/state.json`.** 429 → honour `Retry-After` or 1 hour; 401/403 → 24 hours; 402/credit exhausted → until the next month.
- **Monthly counters in state**, keyed by `YYYY-MM`. A provider is skipped when its monthly cap is reached, and the run report says so.
- **Query cache** keyed by `provider + normalized query`, TTL 24 hours, capped at 200 entries.
- **Dedupe** by canonical URL (existing `normalizeUrl`) and by registrable domain + normalized title.
- **Discovery frequency guard.** The workflow loops up to 10 segments per day and each segment runs discovery by default. Add `lastDiscoveryAt`; skip discovery when the last run was under 20 hours ago unless `--force-discovery` is passed. Without this, 12 queries per run becomes 120 per day and burns Brave's monthly credit.

Suggested caps (all in `config.ts`, all logged):

| Provider | Per run | Per month | Why |
| --- | --- | --- | --- |
| Brave | 12 queries × 10 results | 900 queries | $5 credit ≈ 1,000; 30 daily runs × 12 = 360, leaving headroom for manual runs |
| Exa search | 10 queries | 300 | $10 credit; search is the expensive half |
| Exa contents | 20 pages | 600 | ~$1 per 1,000 pages; this is the cheapest page text |
| Tavily | 5 calls | 300 | fallback only; 1,000 credits/month |

## 6. Candidate routing and source authority

Every search result is classified before it can become anything:

| Class | Signals | Destination |
| --- | --- | --- |
| Official government / university | `.gov.pk`, `.gov`, `.edu.pk`, `.ac.uk`, `.edu`, `.ac.*` | program candidate |
| Official provider | host in registry, or host matches provider name with an about/contact page and same-host apply link | program candidate |
| Recognised scholarship body / university international office | known foundation, donor, or university office domain | lead, promotable |
| Reputable education/news publication | established outlet reporting the scheme | corroboration only; never the source of a fact |
| Aggregator | known SEO scholarship directories | link-following only; never a fact source, never an `officialUrl` |
| Social / unknown | everything else | dropped; a social post may only supply a URL to fetch |

Hard rule: **a program enters the main listing only when its source host is classified official or is already in the registry.** An unknown domain can produce a lead, never a listing, regardless of its score.

When a search result points at an aggregator, the fetcher follows links from that page and looks for the provider's own domain. If none is found, the item is dropped. Aggregators are discovery only, exactly as `AGENTS.md` says.

## 7. Trust score

Score 0–100 before penalties. Every factor is stored with its value so the UI can explain the number.

| Factor | Max | Measurement |
| --- | --- | --- |
| Source authority | 30 | gov/edu 30; official provider 26; recognised body 22; reputable publication 10; aggregator 4; unknown/social 0 |
| Evidence quality | 20 | exact quote present for each core field and found verbatim on the page; any failed quote → 0 |
| Independent verification | 20 | second provider confirms each core field against the same page text |
| Corroboration | 10 | distinct official-ish domains reporting the same cycle |
| Freshness | 5 | ≤30 days 5; ≤90 days 3; ≤180 days 1; older 0 |
| Completeness | 5 | deadline, eligibility, apply route, documents |
| Source history | 10 | prior accurate cycles published from this host |
| Consistency penalty | −15 | conflicting deadline, eligibility, or apply host across sources |
| Scam penalty | −40 | application fee, lookalike domain, no contact page, mismatched apply host, fake urgency |

Core fields: deadline (or a confirmed "no deadline"), eligibility, apply route.

Bands:

| Band | Score | Meaning | Date / Apply |
| --- | --- | --- | --- |
| Verified | 80–100 | official quote, second provider confirms, fresh, no conflicts | date and Apply allowed if the cycle is open/upcoming |
| Provisional | 60–79 | official quote, at least one core field unconfirmed or a minor conflict | "not confirmed"; no Apply |
| Third-party | 35–59 | no official source yet; reputable third parties agree | leads only; no date; no Apply |
| Unverified | 0–34 | weak source or scam signals | leads only or rejected |

Gates (deterministic, applied after the score):

- **G1** No official quote → score capped at 59 and the item can only be a lead.
- **G2** Any core field not confirmed by the second provider → band ≤ provisional.
- **G3** Apply host not on the official domain or a declared portal host → `applyUrl: unverified`.
- **G4** Any scam signal → band ≤ unverified.
- **G5** Closed or archived cycle → no Apply, whatever the score.
- **G6** Source host not official and not in the registry → leads only.

The program-level band is `min(scoreBand, verificationBand)`. The existing per-field `verification` values remain the source of truth for rendering. A high score can never upgrade a field; it can only describe the item.

## 8. Publish rules

**Auto-publish is the default. No human approval step exists in any path below.**

| What the robot finds | What it does, automatically |
| --- | --- |
| Official page, exact quotes, second provider confirms, score ≥ 80 | Writes a program; main listing, **Verified**; date and Apply if the cycle is open/upcoming |
| Official page and quotes, but a core field is unconfirmed or the score is 60–79 | Writes a program; main listing, **Provisional**; no date, no Apply |
| No official page yet, reputable third-party report, score 35–59 | Writes a lead; `/leads/`, **Reported elsewhere**; no date, no Apply |
| Weak source, scam signals, or score < 35 | Rejects it; not rendered |
| A published program changed on its official page | Merges and republishes; appends a new cycle, never overwrites one |

- **Main listing** (`src/data/programs/`): requires at least one official source URL and at least one quote from it. Renders `verified` or `provisional` per field exactly as today.
- **Leads** (`src/data/leads/`, new): third-party and unverified items. No `cycles` array, no date field, no Apply. Each lead shows the title, provider, where it was found, the trust breakdown, and a link to the page.
- **Promotion**: when an official page is found, quoted, and verified, the robot writes the program file and marks the lead `promotedTo`. The lead disappears from `/leads/`.
- **Rejection**: region-locked schemes, closed cycles with no upcoming cycle, non-scholarship pages, and out-of-scope provinces are marked `rejected` with a reason. They stay in the file for audit but are not rendered.
- **The old review queue stops being a gate.** `pipeline/candidates.json` no longer waits for a human. Discovery results are scored and routed to a program, a lead, or rejected; the file remains as an audit trail.

Leads are also `noindex` and absent from the sitemap, site search, archive, and tracker.

Keeping leads in a separate directory is deliberate: it makes it structurally impossible for an unconfirmed item to leak into the home listing, the archive, search, or the tracker.

## 9. Monitoring and updates

- Every published program is re-checked from its own `officialUrl`, not from a hand-maintained registry entry. The registry stays human-owned and is used for seeds and surfaces.
- Same-origin sitemap/RSS/index discovery is derived from the program's origin.
- A content hash change triggers extraction and verification. No change means no AI spend.
- A new cycle is appended; an existing cycle is never overwritten (`AGENTS.md` §10).
- A source that starts failing (403, timeout, layout change) is flagged in the run report; the listing stays at its last verified state and its `lastVerified` date ages honestly.

## 10. Data model changes

Program:

```jsonc
"trust": {
  "score": 86,
  "band": "verified",
  "assessedAt": "2026-11-29T08:00:00.000Z",
  "factors": [{ "id": "source-authority", "value": 30, "max": 30, "note": "gov.pk" }]
}
```

Lead:

```jsonc
{
  "leadId": "...",
  "title": "...",
  "provider": "...",
  "sourceUrl": "...",
  "foundVia": "brave",
  "firstSeenAt": "...",
  "lastChecked": "...",
  "status": "lead" | "promoted" | "rejected",
  "rejectionReason": null,
  "trust": { "score": 42, "band": "third-party", "factors": [] },
  "evidence": [{ "field": "title", "quote": "...", "sourceUrl": "..." }]
}
```

`src/lib/schema.ts` gains `TrustSchema` and `LeadSchema`; the program schema stays strict. `VERIFICATION_STATUSES` is unchanged.

## 11. Failure modes and honest limits

- Search APIs find pages, not facts. Every claim still needs the official page.
- Most leads will be rejected. That is the filter working, not a bug.
- Exa keys from different accounts can fail independently; the pool cools one key at a time.
- DAAD's HTTP 403 from GitHub's cloud IPs is unresolved and is not worked around.
- A lead page can disappear. The lead keeps its `sourceUrl` and last-checked date; no date is ever rendered.
- The trust score is a summary of evidence, not a prediction of legitimacy.

## 12. Decisions (settled 2026-11-29)

**D1 — separate `/leads/` area (A).** The main listing keeps the official-source floor. Leads are auto-published, clearly labelled, and never mixed into the listing, archive, tracker, site search, or sitemap.

**D2 — rule amended (approved).** `AGENTS.md` changes from "no fact without an official source" to "no **program** fact without an official source". Leads are pointers, not facts. Chosen visible labels:

| Internal band | Student-facing label | Where |
| --- | --- | --- |
| verified | Verified | main listing |
| provisional | Provisional | main listing |
| third-party | Reported elsewhere | `/leads/` |
| unverified | Unconfirmed | `/leads/` |

The nav label is **Unconfirmed** (plain language; "leads" stays the internal name and the URL stays `/leads/`). Leads are `noindex` and excluded from the sitemap. A lead may show only title, provider, country, where it was found, and the trust breakdown.

**D3 — Gemini first (A).** Task 2 is complete on `feat/gemini-multi-key` (`016dced`). The workflow now exports `GEMINI_API_KEYS` and `GEMINI_API_KEY_1..20`.

## 13. Phases

| Phase | Work | Exit test |
| --- | --- | --- |
| P0 | Gemini Task 2 + merge `feat/gemini-multi-key` | workflow exports the pool; a dry run shows two vendors available for `verify` |
| P1 | Shared key-pool helper; search layer; frequency guard; registry expansion (20–30 official providers) | unit tests for pool, caps, cooldowns, dedupe; discovery finds new official URLs |
| P2 | Trust score; leads data + schema + `/leads` (brief update first) | gates tested; no lead renders a date or Apply |
| P3 | Auto-publish official programs; self-monitoring from `officialUrl` | golden fixtures: new program, update, conflict, scam; full gate green |
| P4 | UI stamps and explanation; runbook | design rubric ≥ 90, zero automatic fails |

P1's registry expansion is not optional. Search finds the long tail; a curated list of official providers is cheaper and more reliable for the head. Both are needed.

## 14. Delivery status (2026-11-29)

All four phases are implemented on `main` (working tree, pending commit).

- P1: `scripts/pipeline/search/` (providers, client, discover), `scripts/pipeline/key-pool.ts`, registry at 30 entries, workflow exports `BRAVE_API_KEY` / `EXA_API_KEYS` / `TAVILY_API_KEY`.
- P2: `scripts/pipeline/trust.ts`, `LeadSchema` / `TrustSchema`, `src/data/leads/`, `/leads/` page, nav label Unconfirmed, sitemap exclusion.
- P3: `scripts/pipeline/route.ts`, `verify-extraction.ts`, `createProgramFromExtraction`, candidates as audit trail.
- P4: trust stamp on cards and detail page, factor breakdown, runbook and About copy.

Gate: typecheck 0 errors, 293 unit tests passing, build clean (15 pages), 92 e2e passing, 45 design shots captured. Remaining: the human design-rubric score, and the two external blockers already recorded (DAAD 403 from GitHub runners; the live workflow still on a single Gemini key until `feat/gemini-multi-key` merges).
