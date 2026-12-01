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

Field meaning to check:
- applicantStages is the applicant's current level, not the level being funded.
  For a scholarship to pursue a higher degree it is one stage below the funded
  level: master -> bachelor, phd -> master, bachelor -> intermediate. Flag a
  draft that repeats fundedLevels in applicantStages when the page says the
  applicant must already hold the lower degree. Financial aid for students
  already enrolled in a level is the exception: it uses that same level.
- Fix types: dates are "YYYY-MM-DD"; ageMax, experienceYears and monthlyStipend
  are numbers, and a range ("8-18 years") is not a number — use null instead;
  tuitionCovered is true or false; apply URLs are https.