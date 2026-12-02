# Repair a rejected extraction

Your previous answer was rejected by the trust checks. Fix only the problems
listed below, then return the complete corrected JSON object.

## Problems

{{errors}}

## Correction rules

- Change only what the problems require. Keep every other value and quote.
- The top-level object has these keys: `pageKind`, `cycles`, `guide`, and
  optionally `details`. Do not add `sourceUrl`, `evidence`, or any other key at
  the top level. Evidence belongs inside each cycle's `evidence` array.
- Copy every `quote` character for character from the page text in this prompt.
  Do not paraphrase, shorten, join separate list items, or use an ellipsis
  (`...`). If a list item is the evidence, quote that item exactly.
- Every non-null date and the apply URL still needs its matching evidence entry.
- Return JSON only. No markdown fences, no commentary, no extra keys.

## Previous answer

--- BEGIN PREVIOUS ANSWER ---
{{previous}}
--- END PREVIOUS ANSWER ---
