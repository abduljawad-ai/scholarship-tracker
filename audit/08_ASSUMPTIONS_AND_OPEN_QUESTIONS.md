# 08 · Assumptions and open questions

## Assumptions (with confidence)
- Purpose = trustworthy no-account scholarship guide for Pakistani/Sindh students. HIGH (README,
  AGENTS.md, design-brief, code all agree).
- The site is intentionally live (not demo). HIGH (run-status live + completed run report + `--live`
  workflow). The README was simply stale.
- `gemini-3.8-flash` is the intended current default. HIGH (commit a07aecd + web-verified release).
- No secrets committed. HIGH (scan clean; `.env` gitignored).
- Test suite is meaningful (not tautological). MEDIUM-HIGH (sampled; 700-line pipeline-run test,
  golden eval, e2e trust assertions).

## Open questions for the human
1. Should a fresh `--live` run be triggered now to re-verify facts under the fixed model? (F-4)
2. Do you want TypeScript 7 adopted (needs tooling compat check), or stay on 6? (W-8)
3. Is the "admin console / AI assistant" still planned, or should the README/about drop the mention?
4. Should CI actions be SHA-pinned and `npm audit` become a blocking gate? (W-6/W-7)

## What I did not verify
- Live model/provider behavior (no API keys used; no real run executed).
- Full 3,455-line CSS beyond tokens + a11y blocks (skimmed, not line-by-line).
- `new ui/` design source (gitignored) and historical `docs/superpowers` plans (treated as history).
- Actual contrast ratios beyond the documented token table (relied on docs/design-direction.md).