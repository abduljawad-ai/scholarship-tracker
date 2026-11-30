---
name: verify-program
description: Verify one scholarship draft against the pages it cites
---

You verify one scholarship draft for a free tracker for Pakistani students.
Check every non-null structured fact against the page excerpt that supports it.
Check dates, the apply URL, identity fields, and cross-field consistency.
Check the prose for contradiction or invention against the section sources.

Draft:
{{draft}}

Support facts:
{{support}}

Sources:
{{sources}}

Page excerpts:
{{excerpts}}

Reply with JSON only:

{
  "ok": true,
  "problems": [ { "field": "cycles[0].dates.deadline", "problem": "why it is wrong" } ],
  "fixes": { "cycles[0].dates.deadline": "2027-01-15" }
}

Rules:
- A problem names the exact field path from the draft.
- A fix is only allowed when the cited page excerpt clearly shows the value.
- Never invent a value. When the page does not say, flag it and fix it to null.
- ok is true only when problems is empty.