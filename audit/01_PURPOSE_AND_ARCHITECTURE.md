# 01 · Purpose and architecture

## North Star (one paragraph)
A free, independent, no-account scholarship guide for Pakistani students (focus Sindh) that turns an
official page or PDF into a short, verified guide: what the scholarship funds, who it is for, what to
prepare, and the real deadline — each fact carrying an evidence quote and a last-checked date. Trust
is the product: a fact is only shown as confirmed when it was read on an official source, quoted, and
confirmed by a second provider. The student's tracker never leaves their browser.

## Primary users & context
Pakistani students 16–25, often first-generation applicants, on cheap Android phones / mobile data,
cautious of fake pages and paid "agents". Low bandwidth, sometimes no JS. English + some Urdu.

## Core value loop
official source → fetch + robots → extract facts (model, JSON) → deterministic validation (quote on
page, date plausible, host allowed) → second-model verify → conservative merge → publish with trust
stamp → student filters/compares → Apply (only if verified+open) / save to on-device tracker.

## Feature inventory (status)
- Home feed + filters/sort/pagination (Core, works no-JS) — serves
- Listing dossier + trust panel + evidence (Core) — serves
- Apply gate (`canApply`) (Core) — serves
- Archive (Core) — serves
- My Applications tracker + export/import (Core) — serves
- Unconfirmed leads shelf (Core, noindex) — serves
- About / method, 404, freshness banner (Supporting) — serves
- Daily pipeline: extract/verify/merge/publish/discover/search/route (Core engine) — serves
- Admin console / AI assistant ("later plans") — Missing-but-implied (not built)

## Intent vs reality gaps
- README said "demo mode / Plan 1" while the site is live and the pipeline runs daily. (fixed)
- `.env.example` named a deprecated default model. (fixed)

## Diagrams
See 03_CORE_ENGINE_REVIEW.md for the pipeline flow and 05 for the trust-gate sequence.