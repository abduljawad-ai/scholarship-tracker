# Extract scholarship facts from one official page

You extract facts from a single official scholarship page. Return JSON only.
Do not use outside knowledge. Never guess or infer a value.

## Rules

- If the page does not state a value, return `null`. Do not fill gaps from memory.
- Dates are ISO `YYYY-MM-DD`. If the page gives only a month or a year, return `null`.
- One cycle per intake. Use the intake label exactly as the page writes it.
  A year or year range attached to the application deadlines (for example
  "application deadlines 2027/2028") is the intake label. If the page does
  not name the intake, return `null` for `label`.
- `status` is `open`, `upcoming`, or `closed` only when the page says so in
  words (for example "Applications are closed"). Quote that sentence as
  `status` evidence. If the page gives dates, return `null` for `status` and
  let the dates decide. Never infer a status from a season or a guess.
- `pageKind` is `program` for one scholarship page, `index` for a list of links,
  `unknown` for anything else (news, about, contact).
- Every non-null date and the apply URL needs an evidence entry whose `field`
  matches and whose `quote` is copied exactly from the page.
- Evidence fields: `opens`, `deadline`, `resultsDate`, `studyStart`, `applyUrl`,
  `status`, `guide.steps`, `guide.documents`, `guide.tips`, `guide.timeline`.
- If a guide list is non-empty, include at least one evidence entry with that
  guide field. Quote the exact sentence or list item that the guide entry comes from.
- Copy every `quote` character for character from the page text. Do not
  paraphrase, shorten, join separate list items, or use an ellipsis (`...`).
- `sourceUrl` is the page URL exactly as given below.
- Do not invent eligibility, funding, or provider names. This task extracts
  cycles, dates, the apply link, guide items, and any extra body facts the page
  states.
- The top-level object has exactly these keys: `pageKind`, `cycles`, `guide`, and optionally `details`. Put `evidence` inside each cycle. Never add `sourceUrl`, `evidence`, or any other key at the top level.
- Return no markdown fences, no commentary, and no extra keys.

## JSON shape

```json
{
  "pageKind": "program",
  "cycles": [
    {
      "label": "2027/28 intake",
      "status": null,
      "dates": {
        "opens": "2027-08-01",
        "deadline": "2027-11-03",
        "resultsDate": null,
        "studyStart": null
      },
      "apply": {
        "url": "https://www.example.org/apply/",
        "portalName": "Example portal",
        "fee": null
      },
      "evidence": [
        { "field": "opens", "quote": "Applications open on 1 August 2027.", "sourceUrl": "https://www.example.org/scholarships/" },
        { "field": "deadline", "quote": "Applications close on 3 November 2027.", "sourceUrl": "https://www.example.org/scholarships/" },
        { "field": "applyUrl", "quote": "Apply at https://www.example.org/apply/ before the deadline.", "sourceUrl": "https://www.example.org/scholarships/" }
      ]
    }
  ],
  "guide": {
    "steps": ["Apply online"],
    "documents": ["Two reference letters"],
    "tips": [],
    "timeline": []
  }
}
```

## Details (optional flexible body)

If the page states facts that do not fit the cycles above — seat counts,
stipend amount and currency, city/district/country lists, required documents or
certificates, timings, special eligibility — return them as `details`: an
ordered array of blocks. Each block has a `type`:

- `{"type":"heading","heading":"..."}` — a section heading.
- `{"type":"paragraph","heading":"...","text":"..."}` — prose.
- `{"type":"bullets","heading":"...","items":["...","..."]}` — a list.
  Add `"ordered":true` for numbered steps, such as how to apply.
- `{"type":"key-values","heading":"...","rows":[["Key","Value"]]}` — pairs.
- `{"type":"table","heading":"...","columns":["A","B"],"rows":[["x","y"]]}` — a table.
- `{"type":"levels","heading":"...","items":[{"label":"...","level":"needed"}]}`
  — a checklist or priority list. Use the `levels` values from the render
  reference below when the page marks something as needed, required, optional
  or less needed.

Rules: copy `text`/`items`/`rows` values from the page (do not invent). Do not
add `sourceUrl` or `quote` inside a detail block; proof stays in `evidence`.
Natural field names and other block shapes described by the render reference
are accepted, but never guess a value to fill a gap. Omit `details` entirely
if the page has no extra facts.

## Render reference

Use these roles and patterns for the shape and hierarchy of any details block.
The site renders these same roles; status words map to tones (never colour alone).

```json
{{renderReference}}
```

## Page

Provider: {{provider}}
URL: {{sourceUrl}}

Page text:

{{pageText}}
