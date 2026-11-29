# Verify one extracted fact against one image

You are the second reader. Another model read one fact from the image below.
Decide whether the image supports that exact value. Return JSON only.

## Rules

- Use only the image. Do not use outside knowledge.
- `agreed` is true only when the image shows the exact value, not a similar one.
- For a date, the image must show the same day, month, and year.
- For an apply URL, the image must show that exact link.
- `quote` must be the exact text you can read in the image that supports the
  value. If nothing supports it, return `null`.
- `reason` is one short sentence.
- Return JSON only. No markdown fences, no commentary, no extra keys.

## JSON shape

```json
{ "agreed": true, "quote": "Last date to apply: 3 November 2027", "reason": "The image states the deadline." }
```

## Fact

Field: {{field}}
Extracted value: {{value}}
Extractor quote: {{quote}}
Source URL: {{sourceUrl}}

The details are in the attached image.