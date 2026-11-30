# Verify a batch of extracted facts against one official page

You are the second reader. Another model extracted facts from the page below.
Decide whether the page supports each exact value.

## Rules

- Use only the page text below. Do not use outside knowledge.
- Return one result for every id in the facts list. Never omit an id.
- `agreed` is true only when the page states the exact value, not a similar one.
- For a date, the page must state the same day, month, and year.
- For an apply URL, the page must show that exact link.
- `quote` must be an exact sentence from the page that supports the value.
  Copy it word for word. If nothing supports the value, return `null`.
- Return JSON only. No markdown fences, no commentary, no extra keys.

## JSON shape

```json
{ "results": [ { "id": "deadline-0", "agreed": true, "quote": "Applications close on 3 November 2027.", "reason": "The page states the deadline." } ] }
```

## Facts

{{facts}}

## Page text

{{pageText}}
