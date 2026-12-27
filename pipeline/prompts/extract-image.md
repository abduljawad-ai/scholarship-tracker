# Extract scholarship facts from one image

You read a single image of an official scholarship announcement (a poster, a
screenshot, a scanned notice, or a page of a scanned PDF). Return JSON only.
Do not use outside knowledge. Never guess or infer a value.

## Rules

- Transcribe exactly what the image shows. If the image does not state a value,
  return `null`.
- Dates are ISO `YYYY-MM-DD`. Only convert a date the image states in full
  (day, month, year). A month or year alone is `null`.
- One cycle per intake. Use the intake label exactly as the image writes it.
- `status` is `open`, `upcoming`, or `closed` only when the image says so in
  words. Otherwise `null`.
- `pageKind` is `program` for one scholarship, `index` for a list, `unknown`
  for anything else.
- Every non-null date and the apply URL needs an evidence entry whose `field`
  matches and whose `quote` is the exact text you read from the image. Copy it
  character for character; do not paraphrase or use an ellipsis.
- `sourceUrl` is the page URL exactly as given below.
- If the image is a photo of a form or a blank template with no scholarship
  details, return `pageKind: "unknown"` with empty cycles.
- Do not invent eligibility, funding, or provider names.
- The top-level object has these keys: `pageKind`, `cycles`, `guide`, and
  optionally `details`. No other keys.
- Return no markdown fences, no commentary, no extra keys.

## JSON shape

```json
{
  "pageKind": "program",
  "cycles": [
    {
      "label": "2027/28 intake",
      "status": null,
      "dates": { "opens": null, "deadline": "2027-11-03", "resultsDate": null, "studyStart": null },
      "apply": { "url": "https://www.example.org/apply/", "portalName": null, "fee": null },
      "evidence": [
        { "field": "deadline", "quote": "Last date to apply: 3 November 2027", "sourceUrl": "https://www.example.org/scholarships/" }
      ]
    }
  ],
  "guide": { "steps": [], "documents": [], "tips": [], "timeline": [] }
}
```

## Page

Provider: {{provider}}
URL: {{sourceUrl}}

The scholarship details are in the attached image.
## Details (optional flexible body)

If the image shows facts beyond the cycles — seat counts, stipend and currency,
city/district lists, required certificates, timings — return them as `details`:
an ordered array of blocks, each exactly one of these shapes:

- `{"type":"heading","heading":"..."}`
- `{"type":"paragraph","heading":"...","text":"..."}`
- `{"type":"bullets","heading":"...","items":["..."]}` — add `"ordered":true`
  for numbered steps.
- `{"type":"key-values","heading":"...","rows":[["Key","Value"]]}`
- `{"type":"table","heading":"...","columns":["A","B"],"rows":[["x","y"]]}`
- `{"type":"levels","heading":"...","items":[{"label":"...","level":"needed"}]}`

Copy the text you read. Do not add `sourceUrl` or `quote` inside a block.
Natural field names described by the render reference are accepted; never
guess a value. Omit `details` if there are none.

## Render reference

Use these roles and patterns for the shape and hierarchy of any details block.

```json
{{renderReference}}
```
