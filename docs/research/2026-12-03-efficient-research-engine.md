# Efficient research engine — architectures, request cost, and a recommendation

Date: 2026-12-03
Scope: how to research and extract one scholarship page at a time for the least requests and tokens, without giving up the trust rules. Covers five architecture families, a worked cost model for 128 seeds at 2, 3 and 5 calls per seed, the paper and vendor evidence behind each, and one concrete design. All web sources were accessed on 2026-12-03. No application code or other file was changed.

## Summary

| Question | Short answer | Where |
| --- | --- | --- |
| What does one seed cost today? | 7.4 provider calls and ~19k tokens per seed; the report's median of 2 turns counts successful replies, not retries | §1 |
| What is the cheapest credible design? | Deterministic prefetch, one schema-constrained extraction, one independent verifier | §6 |
| What does 128 seeds cost then? | 384 requests and 1.54M tokens: 2.5× fewer requests and 1.6× fewer tokens than today's clean run, in half a day at 750 requests/day | §3 |
| What actually binds? | Gemini's 1M tokens/day per key (3 working keys) at 128 seeds; Groq's 8,000 TPM only when Groq serves extraction as a fallback | §3 |
| What is the biggest quality risk? | 8,000-character truncation moving the deadline out of the pack | §7 |

- The current engine is inefficient at the tail, not the median. Output is 620 tokens, 15% of the 4,096 max, so there is little to shave there. The report shows 64 of 89 seeds finishing in two successful turns, but the same run made 660 provider calls: the turn field keeps only the last attempt, so retries and resumed attempts are invisible in it. The honest cost is 7.4 calls per seed, with seven seeds reporting 12–17 turns [our measurement].
- Three calls per seed is 384 requests for 128 seeds, half a day at the 750-request planning figure; two calls is 256. Requests are not the wall until five calls (640, 85% of one day) [our arithmetic].
- The families differ less in request count than in context strategy. Iterative ReAct re-sends everything; ReWOO and LLMCompiler pay one planner and then one-shot the observations; a prefetch design sends one curated 8,000-character pack [1][2][3].
- The papers support decomposition, not blind single-call extraction. ReWOO is 5× more token-efficient with +4% accuracy on HotpotQA, LLMCompiler is up to 6.7× cheaper, and DocETL finds plans 25–80% more accurate than well-engineered single-call baselines on complex documents [measured in paper][2][3][6]. The resolution for us is one call per *page*, then a verifier — not one call per *program*.
- A three-call design costs 1.54M tokens for 128 seeds against 2.45M at today's clean-run rate: 1.6× fewer tokens, 2.5× fewer requests, and a four-call ceiling instead of a 17-turn tail. The larger 5.1× figure appears only against the contaminated 1,988-turn history and must not be quoted as today's cost [our arithmetic].

## How to read the labels and the arithmetic

- `[vendor claim]` — the vendor's own documentation. Not tested on our pages.
- `[measured in paper]` — a number the paper's authors report on their own benchmark.
- `[our measurement]` — taken from this repo's recorded runs. The clean 2026-12-02 run is 89 seeds and 300 research turns; the older 87-session, 1,988-turn history is quoted only to show the tail.
- `[our arithmetic]` — derived from the measurements and the stated model.
- Four characters ≈ one token. Scholarship pages carry tables, dates, URLs and form labels, which tokenize worse than prose, so this is a floor on tokens, not a ceiling.
- 8,000 characters ≈ 2,000 tokens. That is both the per-page truncation and the total evidence-pack cap.
- A "turn" means one model call. "Requests" means HTTP requests to a model provider.

## 1. What the engine does today

The measured shape of the current engine, from the clean 2026-12-02 run that checked 89 seeds [our measurement]:

- 89 sessions, 300 reported research turns: median 2, mean 3.4, maximum 17. The report keeps only the last attempt per session, so this is a reply count, not a call count.
- The run made 613 Gemini and 47 Groq provider calls (660), including finalize, verification, repairs, retries and fallbacks: 7.4 calls and ~19.1k tokens per seed.
- 64 of 89 sessions report finishing in 2 turns; seven report 12–17, and four report 17.
- 754,376 input and 185,856 output tokens across the reported research turns.
- 620 of 4,096 `maxOutputTokens` at the mean = 15% output use.
- Pages truncated to 8,000 characters.
- Final evidence pack capped at 8,000 characters total, 2,000 per page. That limit was chosen for Groq's 8,000 TPM, which now binds only when Groq serves a fallback call.
- Every session pays at least one research turn, one finalize turn and one verifier call.

The earlier figure — 87 sessions, 1,988 turns, median 12, mean 23, maximum 140 — is historical. It is dominated by failed and retried Groq-era sessions and must not be quoted as today's cost. It is still evidence that an unbounded loop can run to 140 turns; the clean run's 17-turn tail shows the risk is smaller but real.

At 128 seeds at the clean-run rate: 949 provider calls and 2.45M tokens. Three limits sit under that:

- 750 Gemini requests/day is the planning figure (3 working keys × 250 RPD; see §8). 949 calls is 1.3 days; a three-call design is 384 calls, half a day.
- 1M tokens/day per Gemini key, 3M across the three working keys. 2.45M fits but leaves little room; 1.54M for the three-call design fits comfortably. Gemini's 250k TPM per key does not bind at one call per minute.
- `dailyCallLimit` is 180 in the `steady` profile and 300 in `boost`; `PIPELINE_DAILY_CALL_LIMIT` overrides both (the 2026-12-02 run used 2,000). At the defaults, a 128-seed three-call sweep is 2.1 days (steady) or 1.3 days (boost).

One trust caveat on this run: Cloudflare and OpenRouter are not configured, so the verifier route fell back to Gemini. All 84 published programs were checked by the same model family that extracted them, and the run logged `same-provider-key`. Treat "verified" here as a quote-checked sibling call, not cross-vendor agreement.

## 2. The five architecture families

| Family | Requests per seed | Context use | Quality risk | Evidence source |
| --- | --- | --- | --- | --- |
| Iterative one-action ReAct (today) | 3 floor; 7.4 provider calls at the mean; report median 2 turns; report max 17 | One page excerpt (≤8,000 chars) per turn, but the whole transcript is re-sent every turn, so input grows linearly with turns | Runaway tails (17 reported in the clean run, 140 historically); the page holding the answer can fall out of the window; a failed fetch starts another loop instead of a bounded retry | [1] ReAct; [our measurement] |
| Plan-then-execute / ReWOO | 2 + N: planner, N workers, solver | Planner sees the question and tool names only. Each worker sees one observation. No transcript accumulation | The plan is fixed before any page is read, so a 404, a PDF, or a contradicting page cannot change it; a planner error is terminal | [2] [measured in paper] 5× token efficiency, +4% HotpotQA; [4] plan-then-execute beats Zero-shot-CoT on 10 datasets |
| Parallel tool-calling / LLMCompiler | 2 model calls + N HTTP fetches | Planner emits a DAG of calls; the executor sees all observations at once. Good when fetches are independent | Only compiles calls whose arguments are known up front; a call that depends on a previous result degrades back to sequential | [3] [measured in paper] 3.7× latency, 6.7× cost, ~9% accuracy vs ReAct; [7][15] parallel calls |
| Deterministic prefetch + one structured extraction | 3: route, extract, verify; 2 if routing is deterministic | One curated 8,000-character pack per extraction. The model never sees a transcript | Wrong page selected; truncation drops the deadline; a strict schema invites a filled-in guess when the page is silent | [8][13][16] structured outputs; [19][20] managed extractors; [6] single-call baselines are the weakest family on complex documents |
| Batch / offline | 2–3, submitted as rows in one job | Same pack. No interactivity | Errors surface up to 24 h later; a bad schema wastes a whole window; results expire | [10][14][17] |

These are not five points on one line. ReWOO and LLMCompiler cut *latency and repeated context*, not the number of pages read. Prefetch cuts *turns*. Batch cuts *price and quota pressure*, not tokens. Prefetch and batch combine; ReAct's adaptivity and a three-call budget do not.

## 3. The cost model

Assumptions: 2,100 input and 570 output tokens per call; a 2,000-token pack attached to the extraction and verification calls; 128 seeds; Gemini `gemini-3.1-flash-lite` as primary with 750 requests/day (3 working keys × 250 RPD) and 1M tokens/day per key; Groq's free 8,000 TPM only when it serves a fallback call [vendor claim][12][24]. The pack is added on top of the per-call average.

| Calls/seed | Requests | Input at 2,100/call | Input with 2k pack | Output at 570/call | Total with pack | Days at 750/day |
| --- | --- | --- | --- | --- | --- | --- |
| 2 | 256 | 537,600 | 1,049,600 | 145,920 | 1,195,520 | 0.34 |
| 3 | 384 | 806,400 | 1,318,400 | 218,880 | 1,537,280 | 0.51 |
| 5 | 640 | 1,344,000 | 2,112,000 | 364,800 | 2,476,800 | 0.85 |
| Today (clean run, scaled to 128) | 949 | — | — | — | 2,446,694 | 1.27 |

- The three-call design is 1.6× fewer tokens and 2.5× fewer requests than today's clean run (2.45M → 1.54M; 949 → 384). The two-call design is 2.0× and 3.7×. The five-call design uses slightly more tokens than today (2.48M) and saves nothing [our arithmetic].
- Requests are not the constraint until five calls. 384 is 51% of one day's 750-request planning figure; 640 is 85%. The pack is what costs, not the call count.
- Gemini's daily token budget is the real ceiling. At 2,100 + 2,000 + 570 = 4,670 tokens per packed call, two calls in one minute are 9,340 tokens against a 250,000 TPM/key limit, so TPM is comfortable. 1.54M tokens fits under 3M/day; today's 2.45M fits with less headroom.
- Groq's 8,000 TPM binds only when Gemini fails and Groq serves extraction. At 4,670 tokens per packed call that is 1.7 calls per minute; the scheduler enforces this already. With Gemini primary, the 8,000-character pack cap is no longer a Groq requirement.
- The pipeline's own `dailyCallLimit` is tighter than either provider at its default: 384 calls is 2.1 days at 180 (`steady`), 1.3 days at 300 (`boost`). Raising it for a backfill is a config change; the 2026-12-02 run did exactly that with `PIPELINE_DAILY_CALL_LIMIT=2000` [22].

Two run shapes. The scheduled run checks every published program but researches only the ones whose pages changed or whose recheck window expired (`recheckDays` 7, `recheckClosedDays` 30), so a typical day researches roughly 13 of the 89 unique programs: **39 calls and ~0.16M tokens** under this design, and zero calls on a day when nothing changed. A forced full pass over today's 89 unique programs is **267 calls and 1.07M tokens**, inside the `boost` cap of 300; the 128-row registry is a ceiling of 384 calls and 1.54M tokens. The last full pass measured 660 calls and 1.70M tokens for the same 89 programs. The daily figures exclude discovery; the scheduled workflow runs with discovery off.

## 4. Where the tokens actually go, and why caching barely helps

- Across the clean run, input is 754k of 940k research tokens (80%); output is 186k. Most input is transcript that was already sent on the previous turn.
- Cutting output length buys at most a fifth of the per-turn tokens. Cutting turns or transcript growth buys the rest.
- Three vendor claims set the caching math: Gemini's implicit caching is on by default for 2.5+, has a **4,096-token minimum**, and cached tokens still count 1:1 toward TPM [9]. Groq excludes cached tokens from rate limits [12]. Anthropic's cache read is 0.1× base input with a 512–4,096-token minimum depending on model [18].
- Our extraction prompt is roughly system + schema + a 2,000-token pack, so 3–4k tokens — at or below Gemini's floor. Worse, the per-page pack changes every call, so the stable prefix is small. Expect little from caching; do not design around it.
- What actually cuts tokens: replace the growing transcript with one constant-size pack per page, and put a hard call budget on each seed.

## 5. What the evidence supports

### 5.1 Decomposition beats one giant call — on complex documents

DocETL evaluates four document-analysis tasks and reports plans 25–80% more accurate than well-engineered baselines [measured in paper][6]. Its stated reason is that existing frameworks execute most operations "as-is (in a single LLM call)", which is inaccurate on complex documents even with optimized prompts [6]. That is a direct warning against "send the whole page and ask for JSON".

But DocETL's fix is decomposition plus validation, not a longer prompt. For us the unit of decomposition is the page, and the validation is the verifier. One call that reads one page and returns one schema is not the same failure mode as one call that reads a 30-page PDF.

### 5.2 Planning first saves tokens and costs adaptivity

ReWOO decouples reasoning from observations: one plan, then tool calls, then a solver. It reports 5× token efficiency and +4% accuracy on HotpotQA, and robustness when a tool fails [measured in paper][2]. LLMCompiler compiles a DAG of parallel calls and reports up to 3.7× latency speedup, 6.7× cost savings, and ~9% accuracy improvement over ReAct [measured in paper][3]. Plan-and-Solve independently finds that plan-then-execute prompting beats Zero-shot-CoT across ten datasets on GPT-3 [measured in paper][4].

Both assume the plan's calls are known before any observation. For us they mostly are: fetch one to four URLs, extract. The one genuinely unknown is *which* URL is official. That is the single decision worth a model call, which is why the recommendation keeps a cheap router and drops the rest of the loop.

### 5.3 More context is not more accuracy

Lost in the Middle finds a U-shaped curve: performance is highest when the relevant passage is at the start or end, and degrades in the middle [measured in paper][5]. GPT-3.5-Turbo's multi-document QA can drop by more than 20%, and in the worst 20- and 30-document settings falls below its 56.1% closed-book score. Using 50 documents instead of 20 gains only ~1.5% for GPT-3.5-Turbo and ~1% for Claude-1.3, while raising cost. Extended-context models are not better at *using* their context.

This is the argument against sending the whole page and hoping, and for a curated pack with the deadline-bearing section placed first. It is also the argument against a 20-page pack: the gain is marginal and the middle gets worse.

### 5.4 Structured output is a format guarantee, not a truth guarantee

Every product statement in this subsection is a `[vendor claim]`.

- Gemini accepts a JSON Schema as its response format and ships Pydantic/Zod helpers [8].
- Groq's `strict: true` uses constrained decoding and claims 100% schema adherence. It requires every field to be required and `additionalProperties: false`, and **streaming and tool use are not supported with Structured Outputs** [13].
- OpenAI's strict `json_schema` still leaves the application to handle refusals, incomplete responses and business-rule validation, per its own docs [16].
- LlamaParse Extract "guarantees that your data complies with the provided schema" [20]. Google Document AI solves the same problem by configuring or training a processor per document type and returning typed entities [21].
- Firecrawl `/extract` takes a prompt plus a schema, but it is deprecated and will be removed on 2026-12-10 [19]. It is not a candidate.

None of these check whether a value is true. Schema adherence prevents malformed JSON; it does not prevent a plausible wrong date. That is the verifier's job, and it is why the verifier must see the source text, not just the JSON.

### 5.5 Batch changes the price and the quota, not the work

Gemini, Groq and OpenAI all offer roughly 50% off for asynchronous batches, with a 24-hour target and a quota separate from synchronous limits [vendor claim][10][14][17]. Gemini's batch supports structured output but only `generateContent`, with a 48-hour expiry [10]. Groq's batch supports `gpt-oss-120b` at 50%, and the discount does not stack with prompt caching [14]. OpenAI allows 50,000 requests and 200 MB per batch file [17].

One 128-seed sweep is 384–640 rows in a single job. That is inside the published row limits, but check the enqueued-token cap before submitting all of it at once. For a first sweep this is close to free capacity. For a nightly delta of a few changed programs it is the wrong tool: 24 hours is slower than the scholarship pages change.

## 6. Recommendation

Three calls per seed, or two if the routing decision can be made deterministic.

1. **Prefetch deterministically.** Run search (Exa, sitemaps, RSS) to get candidate URLs, as in the 2026-11-27 discovery note [23]. Spend one model call ranking candidates by official-host likelihood and returning at most four URLs. No page text in this call. This replaces a research loop that costs 2 turns at the median and up to 17 with one call.
2. **Fetch and pack.** GET each URL, readability-extract, keep 2,000 characters per page up to 8,000 total. Choose windows around `deadline`, `last date`, `apply by`, `eligib`, `required documents` — not the page head. Put the apply/deadline window first, because position matters [5]. Keep the 8,000-character total: it is now a quality and cost choice that still fits Groq if Gemini falls back.
3. **Extract once, schema-first.** The configured `gemini-3.1-flash-lite` (code default `gemini-3.8-flash`) with a JSON Schema response, or Groq `gpt-oss-120b` with `strict: true` when the pack fits [8][13]. Every field required but nullable, `additionalProperties: false`, temperature 0. A missing value is `null`, never `""` or `"N/A"`.
4. **Verify deterministically, then with a model.** Keep the existing checks: quote appears in the pack, date parses, deadline is plausible, apply URL is on an official host. Then one verifier call on a different vendor with the extractor excluded, given the same pack. The verifier must not be the extractor. This is not wired today: Cloudflare and OpenRouter have no configured key, so the 2026-12-02 run's verifier fell back to Gemini and logged `same-provider-key`.
5. **Budget the tail.** Hard cap four calls per seed: route, extract, at most one repair, verify. On cap, publish nulls and "Not listed". Never let a seed loop.
6. **Batch the backfill, sync the delta.** First 128-seed sweep as one batch job (50% cost, separate quota, 24 h) [10][14][17]. Nightly changes synchronous.

| Metric | Today (clean run) | Recommended |
| --- | --- | --- |
| Calls per seed | 7.4 at the mean; 2 research turns at the median | 3 (4 with one repair) |
| Requests for 128 seeds | 949 at the clean-run rate | 384 |
| Tokens for 128 seeds | 2.45M | 1.54M |
| Gemini days at 750 requests/day | 1.3 | 0.5 |
| Worst case per seed | 17 turns in the clean run (140 historically) | 4 calls |
| Cost vs today | — | 1.6× fewer tokens, 2.5× fewer requests |

If the router is replaced by an official-host allowlist plus sitemap matching, the design is two calls: 256 requests, 1.20M tokens, 0.3 day. Ship three calls first; remove the router only after `npm run eval` shows no accuracy loss on the golden fixtures.

The two operational rules that matter more than the architecture choice: when Groq serves extraction, never issue two packed calls in the same minute on an 8,000-TPM key; and never let the pack exceed 8,000 characters without a section selector, because the tail of the page is exactly where the closing date lives.

## 7. Top 3 quality risks

1. **Truncation drops the deadline.** 8,000 characters covers only part of a long scholarship page, and the deadline often sits near the bottom. Mitigation: select windows around deadline and apply terms, place the deadline window first, and add a regex pre-scan for `last date`, `deadline`, `apply by`, `closing`. If the pre-scan finds nothing, the field stays null and renders "Not listed". Check this on a fixture where the deadline is in the last third of the page.
2. **The schema fills the gap.** A required field plus strict JSON is an instruction to invent a value. Mitigation: nullable fields, an explicit reason code for a missing value, and a normalized quote check that drops any fact whose quote is not found in the pack. The current finalize turn already filters support facts with `page.text.includes(fact.quote)` in `agent/session.ts`, but the comparison is exact and only guards fields the model declared; it does not check verifier fixes. Move the check to `quoteAppearsIn` and apply it to every path that writes a fact.
3. **One call misses multi-part eligibility.** This is DocETL's finding, and scholarship pages often express eligibility as a table or a bulleted list [6]. Mitigation: if the extraction returns fewer than two eligibility criteria and the pack contains a list or table marker, spend the one repair call on eligibility only. Otherwise publish "check the official page".

A fourth, cheap to fix: the prefetcher picks an aggregator. Mitigation: an official-host allowlist applied *before* the extraction call, not after. Aggregators are discovery only, per `AGENTS.md`.

## 8. What is NOT verified

- **750 Gemini requests/day is a planning figure, not a published quota.** It is 3 working keys × 250 RPD. Eight keys are configured (`GEMINI_API_KEY_1..8`); keys 3–7 are disabled (suspended project, deleted service account, invalid key, no free tier), leaving 1, 2 and 8. Per-key limits live in `scripts/pipeline/limits.ts` (250 RPD, 250k TPM, 1M TPD per key) and can be overridden by env. Gemini's free-tier terms say specified limits are not guaranteed [11]. Confirm the real ceiling before planning a one-day sweep.
- **Groq's 8,000 TPM is the free-plan figure for `openai/gpt-oss-120b` on 2026-12-03, and it only binds when Groq serves the call.** Gemini is the primary extractor at 250k TPM and 1M TPD per key. Plan, model and accounting can change the Groq number. Cached tokens are excluded on Groq; input and output otherwise count [12].
- **Every vendor claim is unmeasured here.** "100% schema adherence", "50% batch discount", "guarantees schema compliance", the cache discounts, and the 4,096-token cache floor are vendor statements [8][9][10][13][14][17][18][20]. None was tested on scholarship pages.
- **Every paper number is a benchmark number.** ReWOO's 5×/+4% is HotpotQA, LLMCompiler's 3.7×/6.7×/~9% is its function-calling suite, DocETL's 25–80% is four document tasks, and Lost in the Middle is Wikipedia QA [2][3][6][5]. None is a Sindh scholarship page, a Pakistani portal PDF, or a page that mixes English and Urdu.
- **The two engine baselines are measurements, not this note's.** The clean 2026-12-02 run is 89 seeds, 660 provider calls and 1.70M tokens; its report shows 300 turns (median 2, mean 3.4, max 17), but that field keeps only the last attempt per session and is not the call count. The 87-session, 1,988-turn, median-12, mean-23, max-140 history is older and contaminated by failed Groq-era retries; it is quoted only as a tail example.
- **The token arithmetic is an estimate.** Four characters per token is a prose ratio. Tables, dates, URLs and form labels tokenize worse, so 2,000 tokens for an 8,000-character pack is a floor. The real pack may be 2,300–2,600 tokens.
- **No accuracy A/B has been run.** The 1.6× token and 2.5× request savings are cost claims, not quality claims. `npm run eval` replays the golden fixtures through the real pipeline; it is the gate before this design replaces the current one.
- **The verifier was not independent in the clean run.** Cloudflare and OpenRouter are unconfigured, so all 84 published programs were verified by Gemini, the same model family that extracted them (`same-provider-key`). The extractor's finalize turn does drop support facts whose quote is not a substring of the page, but the verifier's own fixes are not quote-checked, and this is not cross-vendor agreement. Wiring a genuinely different verifier is an open item, not a property of the current data.
- **Caching is assumed not to help.** That follows from the 4,096-token floor and per-page packs, but no measurement was taken on our prompts [9][18]. Measure before adding cache-control blocks.
- **Batch turnaround is a target, not a promise.** 24 hours is the documented window; a batch can expire, and a 128-seed backfill that misses the window delays the whole run [10][14][17].

## 9. What this means for our pipeline

- **Build the three-call path first, behind a flag.** Route, extract, verify. Keep the current agent loop until `npm run eval` shows the new path is at least as accurate on the golden fixtures. The 1.6× token and 2.5× request savings are not worth a wrong deadline.
- **Fix truncation before changing models.** Section-window selection around deadline and apply terms is the cheapest quality win available, and it applies to the current engine too. Naive head truncation is the one bug that a better model will not fix.
- **Keep verification on a different vendor — and wire one.** The verifier must see the same pack and the extractor's JSON, with the extractor excluded from routing. This is already the shape of `verify.ts`, but the vendor is not actually different today: it prefers Cloudflare and OpenRouter, neither is configured, and the 2026-12-02 run fell back to Gemini. Do not collapse the two calls to save one request, and do not call the badge independent until a second vendor answers.
- **Treat 128 seeds as a batch, not a loop.** One job, 50% cost, separate quota. The nightly delta stays synchronous because 24 hours is slower than the pages change.
- **Raise the call cap for the backfill or accept 2.1 days.** At the `steady` default of 180, a three-call sweep cannot finish in a day (2.1 days); `boost` is 300 (1.3 days). Change the number deliberately, with the budget in the commit message, rather than by letting retries through.
- **Do not build on Firecrawl `/extract` and do not build around prompt caching.** One is removed on 2026-12-10; the other probably sits below its minimum cacheable prefix for our prompt shape.
- **Confirm the Gemini ceiling before promising a one-day run.** The 750/day figure is a planning assumption from three working keys, not a published quota. Read the project's AI Studio limits and record them next to the run.

## Sources

All web sources accessed 2026-12-03. Local project files read 2026-12-03.

1. Yao et al., "ReAct: Synergizing Reasoning and Acting in Language Models" — https://arxiv.org/abs/2210.03629
2. Xu et al., "ReWOO: Decoupling Reasoning from Observations for Efficient Augmented Language Models" — https://arxiv.org/abs/2305.18323
3. Kim et al., "An LLM Compiler for Parallel Function Calling" (ICML 2024) — https://arxiv.org/abs/2312.04511
4. Wang et al., "Plan-and-Solve Prompting" (ACL 2023) — https://arxiv.org/abs/2305.04091
5. Liu et al., "Lost in the Middle: How Language Models Use Long Contexts" (TACL 2023) — https://arxiv.org/abs/2307.03172
6. Shankar et al., "DocETL: Agentic Query Rewriting and Evaluation for Complex Document Processing" — https://arxiv.org/abs/2410.12189
7. Google, "Gemini API function calling" — https://ai.google.dev/gemini-api/docs/function-calling
8. Google, "Gemini API structured output" — https://ai.google.dev/gemini-api/docs/structured-output
9. Google, "Gemini API context caching" — https://ai.google.dev/gemini-api/docs/caching
10. Google, "Gemini API Batch API" — https://ai.google.dev/gemini-api/docs/batch-api
11. Google, "Gemini API rate limits" — https://ai.google.dev/gemini-api/docs/rate-limits
12. Groq, "Rate limits" — https://console.groq.com/docs/rate-limits
13. Groq, "Structured outputs" — https://console.groq.com/docs/structured-outputs
14. Groq, "Batch processing" — https://console.groq.com/docs/batch
15. OpenAI, "Function calling" — https://platform.openai.com/docs/guides/function-calling
16. OpenAI, "Structured outputs" — https://platform.openai.com/docs/guides/structured-outputs
17. OpenAI, "Batch API" — https://platform.openai.com/docs/guides/batch
18. Anthropic, "Prompt caching" — https://docs.anthropic.com/en/docs/build-with-claude/prompt-caching
19. Firecrawl, "Extract" (deprecated, removal 2026-12-10) — https://docs.firecrawl.dev/features/extract
20. LlamaIndex, "Overview of Extract" (LlamaParse) — https://developers.llamaindex.ai/llamaparse/extract/
21. Google Cloud, "Document AI overview" — https://cloud.google.com/document-ai/docs/overview
22. Project config and per-key limits — `scripts/pipeline/config.ts`, `scripts/pipeline/limits.ts`
23. Project research note, "Agentic scholarship discovery" (2026-11-27) — `docs/research/2026-11-27-agentic-scholarship-discovery.md`
24. Project research note, "Free AI and search provider limits" (2026-11-28) — `docs/research/2026-11-28-free-ai-provider-limits.md`
