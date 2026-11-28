# Gemini multi-key support — short design

Date: 2026-11-29
Status: proposed — awaiting approval
Owner: primary agent

## Intent and why

The operator has eight free Gemini API keys from separate Google Cloud
accounts, four already stored as GitHub secrets. Today `loadConfig` reads only
`GEMINI_API_KEY`, so the other secrets are ignored and the pipeline reports no
independent verifier. Separate accounts mean separate projects and quotas, so
using all eight gives real failover and capacity.

## Goals

- `loadConfig` accepts a delimited `GEMINI_API_KEYS` secret, numbered
  `GEMINI_API_KEY_<n>` secrets scanned dynamically, and the legacy single
  `GEMINI_API_KEY`.
- The GitHub workflow passes all three forms to the pipeline.
- The existing router key pool handles rotation and per-key cooldowns.
- `.env.example`, `docs/runbook.md`, and config tests are updated.

## Non-goals

- No routing change: `verify` and `extract-long` stay `['gemini', 'cloudflare']`.
- No new provider, model change, or daily call limit change.
- No UI work and no published-data edits.

## Anti-goals

- Never log, print, or commit key values.
- Never turn an invalid key into a verified fact; a rejected call still cools
  that key and leaves the fact provisional.

## Constraints

- Mirror the proven Groq key path: trim, de-duplicate, sort numbered labels
  numerically, and label keys `gemini:<n>`.
- Keep the legacy single key working. If no other keys exist it is `gemini:1`;
  if numbered keys already exist it is `gemini:default`.
- Free-tier quota is per project, not per key, so each of the eight accounts
  must supply its own key. Phone verification may still be required per
  project.

## Approaches

- **A — Mirror Groq (chosen).** Add both `GEMINI_API_KEYS` delimited parsing and
  dynamic numbered `GEMINI_API_KEY_<n>` scanning, with the single key as a
  fallback. Trades a few extra workflow env lines for consistency with Groq,
  reuse of the four secrets already added, and no future code change when the
  remaining four are added.
- **B — Numbered keys only.** Smaller diff, but diverges from the Groq pattern
  and provides no delimited-list option.
- **C — One delimited secret.** Fewest GitHub secrets, but the four numbered
  secrets already created would be wasted and would need repasting.

A is chosen because it reuses existing behaviour and keeps the operator's
current work.

## The how

- `scripts/pipeline/config.ts`: add a Gemini key helper matching `addGroqKey`;
  parse `GEMINI_API_KEYS` on `/[\r\n,;]+/`, scan `/^GEMINI_API_KEY_(\d+)$/`,
  then apply the legacy single key; set `providers.gemini.keys`.
- `.github/workflows/pipeline.yml`: pass `GEMINI_API_KEYS` and
  `GEMINI_API_KEY_1` through `GEMINI_API_KEY_20` alongside `GEMINI_API_KEY`.
- `.env.example` and `docs/runbook.md`: document the new forms and the
  per-project quota note.
- `tests/unit/pipeline-config.test.ts`: cover delimited keys, numbered keys,
  de-duplication, legacy fallback labelling, and no keys.

## Left to the builder

Implement the four file changes, run the full gate (`typecheck`, `test`, `eval`,
`build`, `test:e2e`), open a PR, and merge after CI passes.
