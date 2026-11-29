# 04 · Tech and dependencies

## Inventory (all current, 0 advisories — `npm audit` clean)
Runtime: Node 24 (CI + Cloudflare Pages). Package manager: npm (lockfile committed).
- astro ^7.4.13, @astrojs/sitemap ^3.7.6, @tailwindcss/vite ^4.3.5, tailwindcss ^4.3.5,
  @fontsource-variable/inter ^5.3.0, zod ^4.6.7
- dev: typescript ^6.0.3, vitest ^5.1.2, @playwright/test ^1.65.1, @axe-core/playwright ^4.14.1,
  tsx ^4.23.15, node-html-parser ^9.0.7, unpdf ^2.2.3, @astrojs/check ^0.9.12, @types/node ^26

## Currency check (2026-11-29)
- `npm outdated`: only `typescript` 6.0.3 → 7.0.2 (major). TS7 native compiler is a perf win but
  typescript-eslint may need the TS6 compat package; **roadmap, not safe auto-upgrade**.
- `gemini-3.8-flash` verified current (Gemini deprecations page, 2026-09-22 release). Correct.
- No deprecated/removed APIs observed in use. No polyfills for dead runtimes.

## Decision records
- **Keep Astro 7 + Tailwind 4 + Zod 4.** Boring, current, fit for a static content site.
- **Keep vitest + Playwright + axe.** Right tools; e2e guards the trust rules and a11y.
- **TypeScript 7**: pilot on a branch after checking typescript-eslint/astro-check compat. Do not
  bump in a safe-fix pass.
- **No new dependencies needed.** The codebase already replaces wheels (native fetch, Intl, CSS).

## Supply chain
- Lockfile committed; CI uses `npm ci`; actions are official (checkout/setup-node/upload-artifact).
- Pipeline secrets are scoped to the pipeline workflow only; `contents: write` there, `read` in CI.
- Recommend (roadmap): pin official actions by commit SHA; add `npm audit` to CI as a gate.