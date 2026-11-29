# 06 · Roadmap (work orders)

## Now (done on this branch)
- **W-1 README live status** — done (F-1).
- **W-2 .env.example model** — done (F-2).
- **W-3 reduced-motion scroll** — done (F-3).
- **W-5 Dead-letter permanent fetch failures** — done (F-5) + test.
- **W-6 SHA-pin CI actions** — done (F-7).
- **W-7 `npm audit` CI gate** — done (F-7).
- **W-9 Default-level constant** — done (F-6).
- **W-10 About wording** — done (F-10).

## Blocked / needs the human
- **W-8 TypeScript 7** — BLOCKED: `astro check` rejects TS 7.0. Revisit when the repo can use
  `@astrojs/ts-content-mapper` or TS 7.1+ tooling. Do not bump until typecheck/build/tests are green.

## Done via GitHub Actions (has the secrets)
- **W-4 Re-verify data** — DONE: triggered `pipeline.yml` (run 46265431820) on 2026-11-29; status
  `complete`, 8 checked, `sindh-matric-scholarship` published with a **verified** deadline, and the
  gemini-2.5 "second provider failed" warning is gone (`warnings: []`). run-status advanced to
  2026-11-29T13:03:36Z on main (161b319).

## Later (strategic)
- **W-11 Admin console / AI assistant**: unbuilt and no longer promised in copy; build only if needed.

## Won't do (with reason)
- Rewrite the pipeline / change language — correct and well-tested; rewrite = risk, no evidence.
- Add a human approval step — rejected by the deterministic trust model.
- Replace Astro/Tailwind/Zod — current, fitting, zero vulns.