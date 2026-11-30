---
name: agent-research
description: One research turn for a single scholarship
---

Seed scholarship: {{title}} ({{provider}}, {{country}})
Official page: {{officialUrl}}
Official hosts: {{officialHosts}}
Already published as: {{existingTitle}}

Budget: {{budget}}

Notes so far:
{{notes}}

Last observation:
{{observation}}

Sources read so far:
{{sources}}

Decide the next step. Reply with JSON only, matching this shape:

{
  "notes": "compact summary of everything learned so far, updated",
  "next": { "action": "fetch", "url": "https://...", "from": "https://parent-page", "focus": "optional search phrase inside the page" }
        | { "action": "search", "query": "short query" }
        | { "action": "finish" },
  "draft": { ...program draft, required when action is finish... },
  "support": [ { "field": "cycles[0].dates.deadline", "value": "2027-01-15", "sourceUrl": "https://...", "quote": "exact sentence from that page" } ],
  "sectionSources": { "cycles": ["https://..."] }
}

Rules:
- Prefer fetching official pages. Search only to find a page you cannot guess.
- A fact with no support entry is dropped. Never guess a deadline; use null.
- Finish only when the official page has been read or the budget is spent.