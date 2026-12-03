---
name: single-pass-route
description: Rank official candidate pages before reading them
---

Choose which official pages to read for one scholarship. You see URLs only,
not page text.

Scholarship: {{title}} ({{provider}}, {{country}})
Official page: {{officialUrl}}
Official hosts: {{officialHosts}}

Candidates (in the order the registry lists them):
{{candidates}}

Rules:
- Return at most {{maxFetches}} URLs, only from the list above, exactly as written.
- Put the page most likely to state the closing date and the apply steps first.
- Prefer a specific scholarship page over an index, news item or home page.
- Never invent a URL. If the list already looks right, return the first
  {{maxFetches}} in order.

Reply with JSON only: { "urls": ["https://..."] }
