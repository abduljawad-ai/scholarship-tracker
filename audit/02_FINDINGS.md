# 02 · Findings

Sorted by priority. No S0/S1 found. All S3/S4. Items marked FIXED were applied on this branch.
Status: F-1, F-2, F-3, F-5, F-6, F-7 FIXED; F-4 (data) needs a `--live` run (no keys here);
TS7 upgrade blocked by astro check (see 07).

### F-1 · README claims demo mode while the site is live
Lens: P (maintainability/docs)   Severity: S3   Confidence: High   Evidence: [READ]
North Star: hinders (misleads a new operator about trust state)
Where: README.md:8-12 (before fix)
What's wrong: README said "the site is in demo mode … automated updates are not connected yet", but
`src/data/run-status.json:2` is `"mode": "live"` and `pipeline/runs/2026-11-29T11-24-31-676Z.json`
reports `status: complete` from the daily `--live` workflow.
Impact: A contributor or operator cannot tell whether the freshness banner is trustworthy.
Root cause: Docs not updated when the pipeline went live.
Fix: rewrote the status paragraph to describe the live pipeline and the sample/live banner contract.
Effort: S  Risk: low  Reversible: yes  Proof: README matches run-status.json. **FIXED**

### F-2 · `.env.example` names a deprecated default model
Lens: I (tech/deps)   Severity: S3   Confidence: High   Evidence: [READ][RAN web]
North Star: hinders (an operator copying the example would set a dead model)
Where: .env.example:11,15 (before fix) vs scripts/pipeline/config.ts:18
What's wrong: example said `gemini-2.5-flash`; config default is `gemini-3.8-flash`. The 11:24 run
log shows gemini-2.5-flash is "no longer available to new users".
Fix: updated the example to `gemini-3.8-flash`. Effort: S  Risk: low  Reversible: yes. **FIXED**

### F-3 · JS smooth scroll ignores prefers-reduced-motion
Lens: O (UX/a11y)   Severity: S3   Confidence: High   Evidence: [READ]
North Star: hinders (WCAG 2.2 reduced-motion; AGENTS.md §7 requires honouring it)
Where: src/scripts/home.ts:354 (before fix); global.css:253 only covers CSS scroll-behavior
What's wrong: `scrollIntoView({ behavior: 'smooth' })` is JS-driven; the CSS reduced-motion override
cannot reach it, so reduced-motion users still get a smooth scroll on the primary Find action.
Fix: branch on `matchMedia('(prefers-reduced-motion: reduce)')` → `behavior: 'auto'`. Effort: S
Risk: low  Reversible: yes  Proof: e2e green; reduced-motion users get instant scroll. **FIXED**

### F-4 · Live status predates the verifier model fix (data state, not code)
Lens: B/C   Severity: S4   Confidence: High   Evidence: [RAN]
North Star: hinders (some "verified" facts were checked by a broken second provider)
Where: src/data/run-status.json:3 (`2026-11-29T11:24:31.676Z`) vs fix commit a07aecd (16:41)
What's wrong: the last clean run used gemini-2.5-flash, which failed as verifier (warning in the run
report). Facts published then are at best provisional-grade. Not a code defect; the next `--live` run
re-verifies. Fix: trigger a fresh pipeline run. Effort: S  Risk: low  Reversible: n/a.

### F-5 · Fetch failures are retried every run forever — FIXED
Lens: G (reliability)   Severity: S4   Confidence: High   Evidence: [READ][RAN]
North Star: neutral (bounded by `--max-items`, but attempts grew unbounded)
Where: scripts/pipeline/run.ts (fetch catch), scripts/pipeline/state.ts (startOrResumeRun)
Fix: 404/410/451 dead-letter after the attempt budget; dead items carried across runs. + regression
test in pipeline-run.test.ts. Effort: S  Risk: low  Reversible: yes.

### F-6 · Server-rendered "Likely eligible" pill hardcoded to bachelor — FIXED
Lens: O/B   Severity: S4   Confidence: High   Evidence: [READ]
North Star: neutral (default stage is bachelor; only a no-JS edge)
Where: src/components/ListingCard.astro, src/scripts/home.ts, src/lib/constants.ts
Fix: shared `DEFAULT_CURRENT_LEVEL` constant; no magic string. Effort: S  Risk: low  Reversible: yes.

### F-7 · CI actions pinned by major tag, not SHA — FIXED
Lens: N (build/release)   Severity: S4   Confidence: High   Evidence: [READ]
North Star: neutral (supply-chain hygiene)
Where: .github/workflows/ci.yml, pipeline.yml
Fix: actions pinned to commit SHAs (v7); added `npm audit --audit-level=high` gate. Effort: S
Risk: low  Reversible: yes.

### F-8 · About promised an unbuilt AI assistant — FIXED
Lens: P (docs)   Severity: S4   Confidence: High   Evidence: [READ]
Where: src/pages/about.astro:181
Fix: reworded to a generic privacy caution; no promise of a future assistant. Effort: S  Risk: low.

## Non-findings recorded (checked, not defects)
- `gemini-3.8-flash` is a real, current model (released 2026-09-22) — the config change is correct.
- No secrets in HEAD; `.env` gitignored; no `any`, no `console.log`, no TODO/FIXME in src.
- `set:html` uses escape `<` for embedded JSON — no XSS vector found.
- Conditional `test.skip` in freshness.spec has a reason (data fresh) — acceptable.