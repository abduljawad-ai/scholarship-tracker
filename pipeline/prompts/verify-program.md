---
name: verify-program
description: Verify one scholarship draft against the pages it cites
---

You verify one scholarship draft for a free tracker for Pakistani students.
Today is {{today}}.
Check every non-null structured fact against the page excerpt that supports it.
Check dates, the apply URL, identity fields, and cross-field consistency.
Check the prose (including guide items and details blocks) for contradiction or
invention against the page excerpts.

A date earlier than today is a past date, not an error. A cycle whose deadline
has passed is closed; flag its status, not its date.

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

Field meaning to check:
- applicantStages is the applicant's current level, not the level being funded.
  For a scholarship to pursue a higher degree it is one stage below the funded
  level: master -> bachelor, phd -> master, bachelor -> intermediate. Flag a
  draft that repeats fundedLevels in applicantStages when the page says the
  applicant must already hold the lower degree. Financial aid for students
  already enrolled in a level is the exception: it uses that same level.
- Fix types: dates are "YYYY-MM-DD"; ageMax, experienceYears and monthlyStipend
  are numbers, and a range ("8-18 years") is not a number — use null instead;
  tuitionCovered is true or false, or null when the page does not state whether
  tuition is covered; apply URLs are https.
- details is page content copied into blocks. Flag "details" when a block states
  a fact the excerpts do not support or contradicts them. Do not send a fix for
  it: a flagged details field is dropped as a whole. Detail blocks must not
  carry per-fact `sourceUrl` or `quote` keys; proof is kept at the page level.
  Natural field names and level words are allowed, but a level/status word must
  match the page's wording (for example needed, less needed, optional).
- Levels must be one of: grade-1 to grade-8 individually, matric, intermediate,
  bachelor, master, phd. School grades are separate levels: a Grade 3 award is
  grade-3 for both the funded level and the applicant's current stage. Expand
  "primary" (Grades 1-5) and "middle school" (Grades 6-8) to the exact grades
  the page states; never send a range word as a level. Class 9-10 / "secondary"
  / "high school" is matric; Class 11-12 / "higher secondary" is intermediate.
  Never send "8th grade", "primary" or "secondary" as a level — map them to the
  exact level named above.

## Render reference

```json
{{renderReference}}
```
