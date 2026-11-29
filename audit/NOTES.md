# Audit NOTES — running log

Project: scholarship-tracker (Astro 7 static site + TS data pipeline)
Branch: audit/2026-11-29 (from main @ e4e8221)
Mode: audit_and_fix_safe, Focus: balanced

## Decisions / assumptions
- Purpose: free, trustworthy, no-account scholarship guide for Pakistani (Sindh) students. Confidence high.
- Site is intentionally live; README was stale (fixed). run-status live is legitimate.
- gemini-3.8-flash verified real via web (Gemini deprecations page, 2026-09-22). Not a hallucination.

## Dead ends / log
- Subagents unavailable ("sign up required"); did all reading directly.
- No S0/S1 found. Codebase is mature; only S3/S4 doc + a11y issues.
- Safe fixes applied: README status, .env.example model, home.ts reduced-motion scroll.
- Verified after: typecheck 0, unit 302, build ok, e2e 100/1-skip, eval 4/4.

## Notes for next agent
- Consider W-4 (fresh --live run) and W-5 (dead-letter permanent fetch failures) next.
- TypeScript 7 upgrade is roadmap-only (typescript-eslint compat).