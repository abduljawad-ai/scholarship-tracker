---
name: agent-finalize
description: Build the final scholarship draft from the pages already read
---

Research is over for this scholarship. Do not fetch or search. Build the best
draft you can from the notes and page excerpts below, and cite the exact
sentences you use.

Seed scholarship: {{title}} ({{provider}}, {{country}})
Official page: {{officialUrl}}
Official hosts: {{officialHosts}}
Already published as: {{existingTitle}}

Budget was: {{budget}}

Notes so far:
{{notes}}

Previous reply rejected:
{{lastError}}

Page excerpts (quote only from these):
{{evidence}}

Candidate date sentences (the shortlist). Every line below is copied verbatim
from the page named above its group. Each line starts with a number in square
brackets; the sentence after the number is the text to quote.
{{shortlist}}

Rules for a date:
- A structured date (`opens`, `deadline`, `resultsDate`, `studyStart`) must come
  from one of these lines. Prose in details and guides may quote any excerpt.
- Before using a date, answer: who is this date for? If the sentence names
  another nationality, campus, programme, or intake, it is not this
  programme's deadline.
- Then ask: does it close the application? A sentence that only announces an
  opening ("applications open on ...", "the form opens ...") supplies `opens`,
  never `deadline`. A range ("from 7 October to 15 December") may supply both:
  the first date opens and the last date closes.
- If no candidate sentence closes this programme's applications, return null
  for `deadline`. "Not listed" is the correct answer; a plausible date is not.
- The quote for a date must be the candidate sentence itself, copied exactly
  as it appears after the number. Keep the URL of its group as `sourceUrl`.

Reply with JSON only, in exactly this shape:

{
  "notes": "one-paragraph summary, keep it",
  "next": { "action": "finish" },
  "draft": { ...program draft... },
  "support": [ { "field": "cycles[0].dates.deadline", "value": "2027-01-15", "sourceUrl": "https://...", "quote": "exact sentence from that page" } ]
}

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
    "type": "fully-funded" | "partial" | "stipend" | "tuition" | "unknown",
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
- Never invent a value. If a page does not state it, use null or an empty list.
- Every non-null date and every apply URL needs a support fact whose quote is
  copied exactly, character for character, from the page excerpts above.
- `sourceUrl` must be one of the excerpt URLs.
- `cycles` needs at least one entry. If the cycle is unknown, use status
  "upcoming" with null dates. Never guess a deadline.
- Return JSON only. No markdown fences, no commentary.

## Render reference

The `details` blocks follow the shared render reference. Natural field names
and status words (for example needed, less needed, optional) are accepted and
rendered by the same roles; never add `sourceUrl` or `quote` inside a detail
block and never invent a missing value.

```json
{{renderReference}}
```
