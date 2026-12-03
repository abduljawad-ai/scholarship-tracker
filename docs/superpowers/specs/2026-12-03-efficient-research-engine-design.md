# Efficient research engine — Phase A + B design

Date: 2026-12-03
Status: **approved direction** — A now, B behind a flag after eval
Owner: primary agent
Evidence: `docs/research/2026-12-03-efficient-research-engine.md`
Supersedes: the per-scholarship research-loop budget in
`2026-12-01-agentic-parallel-pipeline-design.md` §9

## 1. Intent

Cut the cost and tail of one research pass without giving up a single trust
rule. The measured 2026-12-02 run checked 89 unique scholarships and reported
300 research turns, but spent **660 provider calls and 1.70M tokens** including
finalize, verification, repairs and retries. The report's turn field keeps only
the last attempt per session, so a median of 2 turns is not a median of 2 calls.
Rejected replies and resumed attempts are retried outside it, which is where the
extra calls come from.

The target is a hard four-call ceiling per scholarship and a single-pass path
that fits the `boost` daily cap:

| Run | Today | Phase A (loop hardened) | Phase B (single pass) |
| --- | --- | --- | --- |
| 89 unique, forced | 660 calls / 1.70M | ≤ 400 calls / ~1.3M | **267 calls / 1.07M** |
| 128 unique, forced | 949 / 2.45M | ≤ 600 / ~1.9M | **384 / 1.54M** |
| Typical day (~13 due) | ~50–65 / ~0.2M | ~45 / ~0.17M | **39 / 0.16M** |
| Worst day (all changed) | 660 / 1.70M | ≤ 400 / ~1.3M | **267 / 1.07M** |

The "5.1×" figure in an earlier draft came from a contaminated 1,988-turn
history. It is not a target and must not be quoted.

## 2. Goals

1. Count **every provider request** — including rejected replies and retries —
   against a four-call ceiling per scholarship.
2. Put the deadline/apply window first in every evidence pack, so 8,000
   characters stop cutting off the fact that matters most.
3. Send a JSON schema with extraction and verification requests instead of a
   bare JSON MIME type.
4. Run the quote gate on normalized text and apply it to every path that writes
   a fact, including verifier fixes.
5. Add a single-pass path (prefetch, route, extract, verify) behind a flag.
6. The loop remains the rollback path. Single-pass became the default on
   2026-12-03 after `npm run eval` and the 10-seed shadow showed no accuracy
   loss.
7. Record, in the run report, when verification used the same provider as
   extraction.

## 3. Non-goals

- No UI or badge copy change in this phase. The public "verified" label stays.
- No new AI vendor without a configured key.
- No rewrite of fetch, PDF, robots, provenance, publishing or commits.
- No batch API in the first cut; it is an optional backfill lane, not the
  architecture.
- No change to `programId`, cycle history, or tracker keys.

## 4. Trust invariants (unchanged)

- Official host only; aggregators are discovery, never sources.
- A missing deadline renders "Not listed", never a date. A missing amount
  renders "Not confirmed".
- Apply appears only for an open or upcoming cycle with a real apply URL.
- Every published program carries one page-level `sources` list.
- A closed cycle stays closed, with no Apply button.
- `run-status.json` flips to `live` only after a clean live run publishes at
  least one program.
- Same-provider verification is weaker than cross-vendor verification and must
  be reported as such; it does not become "independent" by being a second call.

## 5. Phase A — harden the loop (ship first)

Phase A changes no architecture. It makes the existing loop bounded and makes
the pack trustworthy.

### A1. Hard four-call budget

- `AgentBudget.turns` already includes the finalize turn; verification is one
  more call. Set `turns: 3` for both `steady` and `boost`, giving at most
  **3 research/finalize calls + 1 verify = 4**.
- Add a local `providerCalls` counter that increments on **every** request,
  before parsing. Rejected JSON, malformed actions, quota retries and
  same-key retries all consume it.
- When the counter reaches the cap, the next request must be the finalize
  prompt. If the finalize reply is unusable, publish a null draft with the
  pages already read and the reason in the report; do not retry.
- Keep `maxAttempts` only for transport failures that never reached the model,
  and count them too.
- Report `calls` next to `turns` so the next run can show the retry rate.

Files: `scripts/pipeline/agent/session.ts`,
`scripts/pipeline/orchestrator.ts` (budget), `scripts/pipeline/types.ts` and
`PipelineState`/report schema for the new counter.

### A2. Deadline-first pack

Add `scripts/pipeline/pack.ts` with one function used by the loop, the
single-pass path and the verifier:

```ts
packPages(pages: { url: string; text: string }[], options: {
  totalChars: number   // 8_000
  pageChars: number    // 2_000
}): { text: string; used: Array<{ url: string; windows: number }> }
```

Rules:

- Score each page by deadline/apply terms first, then eligibility, funding,
  documents.
- Within a page, select windows around `deadline`, `last date`, `apply by`,
  `closing`, `eligib`, `required documents`, `stipend`, `benefit`, `how to
  apply`. Order the deadline/apply window first.
- Deduplicate overlapping windows; keep the original order inside a window.
- Fall back to the page head only when no keyword window exists.
- Total output never exceeds `totalChars`; each page never exceeds
  `pageChars`.
- Prefix each block with its URL so support quotes stay attributable.

Replace `evidencePack()` in `agent/session.ts` and the verifier's
`buildVerifierExcerpt` caller with this module. The verifier keeps its 4,000
char/page limit but uses the same ordering.

Tests: deadline at 90% of a 60k page survives; a page with no deadline falls
back to the head; total length is bounded; windows do not overlap; the
deadline block is first.

### A3. Normalized quote gate

- Replace `page.text.includes(fact.quote)` in `supportedFacts` with
  `quoteAppearsIn(fact.quote, page.text)` from `scripts/pipeline/text.ts`.
- Apply the same check when the verifier fixes a field: a fixed date, URL,
  stipend or title must appear in the excerpt (normalized for dates/URLs) or
  the fix is rejected and the original value stays.
- Keep `stripUnsupported` as the last step before publish; a field without a
  surviving support fact is null.
- Add a unit test with curly quotes, non-breaking spaces and a date formatted
  `06/01/2027` against `2027-01-06`.

Files: `scripts/pipeline/agent/session.ts`, `scripts/pipeline/verifier.ts`,
`scripts/pipeline/text.ts`.

### A4. Schema-constrained Gemini requests

- Extend `AiRequest` with an optional `responseSchema` (JSON Schema object).
- In `providers/gemini.ts`, send `generationConfig.responseMimeType =
  "application/json"` and `responseJsonSchema` when present. The older
  `responseSchema` field is a restricted OpenAPI subset and rejects
  `additionalProperties` with a 400 (verified live against
  `gemini-3.1-flash-lite`); `responseJsonSchema` accepts the full schema.
- Derive the schema for the finalize draft/support reply and the verifier
  reply from the existing Zod schemas; do not hand-maintain a second schema.
- Every object: `additionalProperties: false`, every property required, every
  nullable field expressed as `nullable: true` or a `["type", "null"]` union.
- On a provider 400 that names the schema, retry once without it and record a
  warning. Do not fail the seed for a schema-format mismatch.
- Keep temperature 0.

This prevents malformed JSON and repair calls; it does not make a value true.
The quote gate remains the truth check.

Files: `scripts/pipeline/types.ts`,
`scripts/pipeline/providers/gemini.ts`, `scripts/pipeline/agent/prompt.ts`,
`scripts/pipeline/verifier.ts`, a small `schema-to-json.ts` helper.

### A5. Verification provenance

- The router already prefers Cloudflare then OpenRouter for `verify`, and
  falls back to Gemini. Keep that order.
- Add `verificationProvider` and `verificationIndependent` to the session
  report. `false` when the provider equals the research provider.
- Do not change the public badge in this phase. The point is to stop claiming
  independence in reports and docs when there is none.
- If `CLOUDFLARE_API_TOKEN` + `CLOUDFLARE_MODEL` or `OPENROUTER_API_KEY` +
  `OPENROUTER_MODEL` are present, the existing router already uses them; no
  new key handling is needed.

### A6. Observability

The run report gains per session:

- `calls` (every provider request) and `retries` (`calls - turns`)
- `packChars`, `packPages`, `deadlineWindowFirst` (boolean)
- `quoteDrops` (facts removed by the normalized gate)
- `verificationProvider`, `verificationIndependent`

The summary prints calls per session and the tail (max calls), not just turns.

Files: `scripts/pipeline/types.ts`, `scripts/pipeline/orchestrator.ts`,
`scripts/pipeline/report.ts`, `scripts/pipeline/agent/session.ts`,
`tests/unit/pipeline-report.test.ts`.

## 6. Phase B — single pass behind a flag

Flag: `PIPELINE_ENGINE=loop|single-pass`, default `single-pass`. The
orchestrator branches before `runResearchSession`; session state, report shape,
publishing, verification and commits are reused. Set the flag to `loop` to roll
back without touching data.

Pipeline per scholarship:

1. **Candidates.** Use `seed.pageUrls`, `seed.indexUrls`, sitemap links and
   optional search hits. Filter to `officialHosts` before any model call.
   Cap at 8 candidates; fetch at most 4.
2. **Route (0–1 call).** If exactly one official candidate remains, skip the
   model. Otherwise one cheap call ranks candidates and returns at most four
   URLs. No page text in this call.
3. **Pack.** `packPages()` with 2,000 chars/page and 8,000 total, deadline
   window first.
4. **Extract (1 call).** Gemini `gemini-3.1-flash-lite` (configured) with the
   draft schema, temperature 0, nullable fields. The reply includes the draft
   and one support quote per non-null field.
5. **Gate.** Run `quoteAppearsIn` on every support quote; drop unsupported
   fields. Run the existing URL/date/cycle checks.
6. **Verify (1 call).** A different vendor when configured, with the same pack
   and the extractor's draft. The verifier may reject fields; it may fix a
   field only when the excerpt shows the value, and the fix goes through the
   same normalized gate.
7. **Repair (0–1 call).** Only fields the verifier rejected. One call, no
   loop. At four calls total, publish the surviving fields and nulls.

Failure behaviour: a fetch failure, an empty draft or a verifier failure
leaves the existing program unchanged, exactly as today. No partial write.

New files:

- `scripts/pipeline/pack.ts`
- `scripts/pipeline/prefetch.ts`
- `scripts/pipeline/single-pass.ts`
- `scripts/pipeline/json-schema.ts`
- `scripts/pipeline/gate.ts`
- `scripts/pipeline/ask.ts`
- `pipeline/prompts/single-pass-route.md`

Changed files:

- `scripts/pipeline/orchestrator.ts` — branch on `config.engine`
- `scripts/pipeline/config.ts` — `engine`, budgets, pack sizes
- `scripts/pipeline/providers/gemini.ts` — schema
- `scripts/pipeline/verifier.ts` — pack, schema, independent provider report
- `scripts/pipeline/agent/session.ts` — shared pack and quote gate
- `scripts/pipeline/eval.ts` — replay the loop and the single-pass path

## 7. Cost model and operating envelope

Per seed at 3 calls: 3 × (2,100 input + 570 output) + 2 × 2,000 pack ≈
**12,010 tokens**. A repair adds ≈ 4,670. At four calls the ceiling is
≈ 16,680 tokens.

| Run | Seeds | Calls | Tokens | Gemini RPD | Gemini TPD |
| --- | --- | --- | --- | --- | --- |
| Daily, nothing changed | 0 | 0 | 0 | 0% | 0% |
| Daily, typical | ~13 | 39 | 0.16M | 5% | 5% |
| Daily, all changed | 89 | 267 | 1.07M | 36% | 36% |
| Forced full, 89 | 89 | 267 | 1.07M | 36% | 36% |
| Forced full, 128 | 128 | 384 | 1.54M | 51% | 51% |

Assumptions: 750 requests/day (3 working Gemini keys × 250 RPD), 1M tokens/day
per key, Groq's 8k TPM only on fallback. The scheduled run rechecks every
published program (about 356 page fetches) and researches only changed or
aged-out seeds; HTTP time dominates a quiet day, not model calls.

## 8. Eval and gates

Add fixtures before changing defaults:

- deadline in the last 10% of a long page
- no deadline anywhere
- two cycles, one closed and one upcoming
- aggregator page plus one official page
- Class VIII applicant whose award funds matric (SSESP shape)
- a page with a stipend paid through a school

`npm run eval` must replay both the loop and the single-pass path. Phase B is
allowed to become the default only when:

- every fixture keeps its expected cycle, deadline, apply URL and status;
- no fixture gains a fact that the quote gate cannot support;
- `npm run typecheck`, `npm test`, `npm run build`, `npm run test:e2e` pass;
- a 10-seed shadow run has zero calls above four and no new null on a fixture
  that previously had a value.

## 9. Rollout

1. **A on `main`.** Budget, pack, quote gate, schema for finalize/verifier.
   Run the gate and one forced full pass. Compare calls, tokens, quote drops
   and nulls against the 2026-12-02 report.
2. **B behind `PIPELINE_ENGINE=single-pass`.** Run 10 seeds with
   `--no-commit`, inspect the drafts, then a full shadow pass.
3. **Enable B for the backlog first, then default.** Done on 2026-12-03: the
   10-seed known-scope shadow published 10/10 with 39 calls, zero sessions above
   four, no lost verified fact and no placeholder cycle. Single-pass is now the
   default; the loop stays callable with `PIPELINE_ENGINE=loop`.
4. **Rollback:** set `PIPELINE_ENGINE=loop`. Data is unchanged; each run commits
   per scholarship, so a bad batch can be reverted by `programId`.

## 10. Risks and mitigations

| Risk | Mitigation |
| --- | --- |
| Window selection misses a deadline | Regex pre-scan, deadline-first, fixture at 90% depth, publish "Not listed" when absent |
| Strict schema returns nulls | Nullable fields, one repair only, report null rate against the fixture baseline |
| Router picks an aggregator | Official-host allowlist before any model call |
| Retry budget hides bad replies | Count every provider request, report retries, fail closed at four |
| Same-provider verification is called independent | Report `verificationIndependent: false`; keep badge copy unchanged until a brief |
| Single-pass loses multi-part eligibility | One eligibility-only repair; otherwise "check the official page" |
| Batch backfill expires | Do not use batch for the first cut; keep synchronous |

## 11. Open decisions

1. **Second verifier vendor.** Cloudflare or OpenRouter needs a key. Until
   then, verification is Gemini-on-Gemini and the report says so.
2. **Badge semantics.** If same-provider checks remain, should the public
   label stay "verified" or become "checked against the official page"? This
   needs a design-brief update, not a code change.
3. **Daily recheck window.** 7 days is the current default. Shortening it
   raises daily calls; lengthening it raises staleness. Keep 7 until the new
   call counts are measured.
4. **Old `extract.ts` path.** Keep it for fixtures and as a fallback until the
   single-pass path has a full eval record.

## 12. Acceptance checklist

- [ ] Every seed, including retries, uses at most four provider calls.
- [ ] Forced full pass over 89 seeds is at most 300 calls and 1.2M tokens.
- [ ] Deadline at 90% page depth survives the pack.
- [ ] Every non-null fact has a normalized quote in the pack.
- [ ] Verifier fixes pass the same quote gate.
- [ ] Gemini requests carry a response schema; a schema 400 falls back with a
      warning, not a failed seed.
- [ ] Report shows calls, retries, quote drops and verification provenance.
- [ ] `npm run eval`, typecheck, unit, build and e2e are green.
- [ ] `PIPELINE_ENGINE=loop` still works after B ships.
- [ ] No changed `programId`, cycle history or tracker key.
