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

Previous reply rejected:
{{lastError}}

Last observation:
{{observation}}

Search results:
{{searchResults}}

Sources read so far:
{{sources}}

Decide the next step. Reply with JSON only, matching this shape:

{
  "notes": "compact summary of everything learned so far, updated",
  "next": { "action": "fetch", "url": "https://...", "from": "https://parent-page", "focus": "optional phrase" }
        | { "action": "search", "query": "short query" }
        | { "action": "finish" },
  "draft": { ...program draft, required when action is finish... },
  "support": [ { "field": "cycles[0].dates.deadline", "value": "2027-01-15", "sourceUrl": "https://...", "quote": "exact sentence from that page" } ]
}

On a fetch you may omit "from": the harness then uses the page you just read.
Omit "focus" unless you want a window around a phrase. Send "draft": null and
"support": [] on every turn that does not finish.

The draft has exactly this shape. No extra keys, no markdown.

{
  "title": "string",
  "provider": "string",
  "providerType": "gov" | "university" | "foundation" | "org",
  "country": "string",
  "fundedLevels": ["grade-1" | "grade-2" | "grade-3" | "grade-4" | "grade-5" | "grade-6" | "grade-7" | "grade-8" | "matric" | "intermediate" | "bachelor" | "master" | "phd"],
  "applicantStages": ["grade-1" | "grade-2" | "grade-3" | "grade-4" | "grade-5" | "grade-6" | "grade-7" | "grade-8" | "matric" | "intermediate" | "bachelor" | "master" | "phd"],
  "fields": ["string"],
  "eligibility": {
    "nationalities": ["PK"],
    "ageMax": null,
    "minDegree": null,
    "minMarks": null,
    "englishTest": null,
    "experienceYears": null,
    "other": []
  },
  "funding": {
    "type": "fully-funded" | "stipend" | "tuition" | "partial" | "unknown",
    "tuitionCovered": false,
    "monthlyStipend": null,
    "currency": null,
    "otherBenefits": []
  },
  "guide": { "steps": [], "documents": [], "tips": [], "timeline": [] },
  "details": [
    { "type": "heading", "heading": "..." },
    { "type": "paragraph", "heading": "...", "text": "..." },
    { "type": "bullets", "heading": "...", "items": ["..."], "ordered": false },
    { "type": "key-values", "heading": "...", "rows": [["Key", "Value"]] },
    { "type": "table", "heading": "...", "columns": ["A", "B"], "rows": [["x", "y"]] }
  ],
  "cycles": [
    {
      "label": "2027-2028",
      "status": "open" | "upcoming" | "closed",
      "dates": { "opens": null, "deadline": null, "resultsDate": null, "studyStart": null },
      "apply": { "url": null, "portalName": null, "fee": null }
    }
  ],
  "sources": []
}

Field meaning — these two arrays are not the same thing:
- fundedLevels: the study levels the award pays for. A master's scholarship is ["master"].
- applicantStages: the level the applicant is at now, when applying. A master's taken
  after a bachelor's is ["bachelor"]; a PhD after a master's is ["master"]; a bachelor's
  taken after intermediate is ["intermediate"]. Financial aid for students already
  enrolled in a level uses that level. Never copy fundedLevels into applicantStages
  without checking who the page says may apply.
- School grades are individual levels: a Grade 3 award is ["grade-3"]. A range
  such as "primary" (Grades 1-5) expands to every grade it covers, and "middle
  school" (Grades 6-8) likewise. Grade 9-10 is matric; Grade 11-12 is
  intermediate. Never use a range word itself as the level.
- Roman numerals follow the same rule: Class I-VIII are grade-1 to grade-8,
  Class IX-X are matric, Class XI-XII are intermediate. When a page names the
  class the student must be in ("Scholarships for Class VIII"), that class is
  the applicantStages value even if the award pays for later years. A Class
  VIII award that funds secondary school is applicantStages ["grade-8"] with
  fundedLevels ["matric", "intermediate"]; it is not a matric award.
- nationalities: use ["PK"] when the page says the program is open to
  Pakistani students, or to all/international students. Use another code only
  when the page restricts eligibility.
- guide: when the official page states how to apply, which documents are
  required, useful tips, or a timeline, copy them into guide.steps,
  guide.documents, guide.tips and guide.timeline. Use the page's own
  requirements, not generic advice. Leave a list empty when the page does not
  state it, and add a support fact for every non-empty guide list.
- details: extra facts the page states that the fixed fields do not cover, such
  as selection criteria, required documents, fees, or important notes. Return
  an ordered array of blocks, each exactly one of the five types shown in the
  shape above. Copy the page's words. Omit details when the page has none.

Types: dates are "YYYY-MM-DD" or null. ageMax, experienceYears and monthlyStipend are
numbers or null; a range such as "8-18 years" is not a number, so use null. tuitionCovered
is true or false. Apply URLs are https and must be the real application page.

A "field" in support is a dotted path into that draft, using exactly one of:
- fundedLevels, applicantStages, fields
- eligibility.nationalities, eligibility.other, eligibility.ageMax,
  eligibility.minDegree, eligibility.minMarks, eligibility.englishTest,
  eligibility.experienceYears
- funding.type, funding.monthlyStipend, funding.currency, funding.otherBenefits
- guide.steps, guide.documents, guide.tips, guide.timeline
- cycles[N].label, cycles[N].apply.url, cycles[N].dates.opens,
  cycles[N].dates.deadline, cycles[N].dates.resultsDate, cycles[N].dates.studyStart

Rules:
- Prefer fetching official pages. Search only to find a page you cannot guess.
- After a search, fetch one of the results. Never repeat a search you already ran.
- Do not spend more than 2 searches in a row without fetching a page.
- When the budget line says LAST TURN, reply with action "finish" and the best
  draft you can build from the pages already read. Do not fetch or search again.
- Finish once you have read the official page and know the deadline, the apply
  page, and any guide details it states. Unknown facts are fine: leave them null.
  Do not search for values you cannot verify.
- Every non-null date and every apply URL needs a support fact with a quote
  copied exactly from that page. A date without support is dropped.
- Never guess a deadline. If the page does not state one, use null.
- A date or apply URL with no support entry is dropped; the verifier also
  checks the other facts against the support entries.
- Finish only when the official page has been read or the budget is spent.

## Render reference

The `details` blocks follow the shared render reference. Natural field names
and status words (for example needed, less needed, optional) are accepted and
rendered by the same roles; never add `sourceUrl` or `quote` inside a detail
block and never invent a missing value.

```json
{{renderReference}}
```
