# Plan: scholarships + government schemes, one trusted site

Status: approved 2026-12-14. Phase 0 complete 2026-12-15: 3 complete
sources, 6 partial. The Phase 1 skeleton may proceed with 3 seeds; live
publication stays gated at 12 complete sources.
Owner: primary agent. Brief: `docs/design-brief-schemes.md`.
Scope decision: lean v1 first (one scheme page, 15 verified entries, no daily
automation). Later phases are documented but gated behind v1 shipping clean.

## 1. The shape

Keep `/` exactly as it is: the scholarship landing page and the default entry
point. Add a second catalogue at `/schemes/` for Pakistani government schemes
(cash relief, loans, skills, health, transport, farming), using the same shell,
tokens and trust rules.

Scholarships and schemes never share a schema, a data folder, a pipeline queue
or a search budget. They share the visual system, the fetch/verify primitives
and the sitemap.

Why not one universal schema: `ProgramSchema` is `.strict()` and requires
`fundedLevels`, `applicantStages`, `funding`, and at least one cycle. A petrol
subsidy or a widow pension has no study level and no cycle. It would publish as
a shell full of "Not listed" and "Not confirmed", which the current gate
already refuses for discovered pages. Two types is the honest model.

## 2. Evidence (2026-12-14)

| Source | Result | What it states |
| --- | --- | --- |
| `https://www.punjab.gov.pk/flagship-projects` | 200 | Paginated official index: Rahmat Card, Ramzan Nigehban Card, Parwaaz Card, Apni Chhat, cancer initiative, Dastak, and more. |
| `https://www.punjab.gov.pk/parwaaz-card` | 200 | "Interest-free loans of up to PKR 1,000,000 (repayable in easy monthly installments)" for overseas-employment costs. |
| `https://www.punjab.gov.pk/honhaar-scholarships` | 200 | A news article (14 Dec 2026) about expanding Honhaar; not a scheme portal. Discovery only. |
| `https://hunarmand.bisp.gov.pk/` | 200 | BISP Dynamic Registry required, Matric minimum, age 18-40, one person per family, named districts, registration at centres. |
| `https://www.bisp.gov.pk/` | 200 | Programme navigation; Hunarmand and savings subdomains linked. |
| `https://www.navttc.gov.pk/` | 200 | Training batches and assessments. The domain also served 9 casino/betting paths with HTTP 200; treat as untrusted. |
| `https://www.psdf.org.pk/` | 200 | Trainings with "stipend on completion", 250+ trades. |
| `https://www.hec.gov.pk/` | 200 | Student support pages already in the scholarship registry. |
| `https://www.pmyp.gov.pk/` | 200, JS-only | "Digital Youth Hub". Not crawlable as HTML today. |
| `https://www.ehsaas.gov.pk/` | DNS failure | Domain does not resolve. Do not use. |
| `https://www.nadra.gov.pk/` | 403 to bots | Not usable as a fact source. |
| `youth.sindh.gov.pk`, `ssp.sindh.gov.pk`, `sindh.gov.pk`, `peef.org.pk` | DNS/TLS failure here | Must be verified on the GitHub runner before registry entry. |
| `seef.sindh.gov.pk` | TLS chain error | Same. |
| Sitemaps on Punjab / BISP / HEC | 404 | Discovery must use index pages, not sitemaps. |
| Search API | HTTP 402 | No search-engine evidence in this pass. Source list is direct-fetch only. |

Consequences: source health is a deliverable, not an assumption. Official
domains can host spam. "All schemes" is a direction, not a launch claim.

## 3. Product model

### Routes

| Route | Job | Primary action |
| --- | --- | --- |
| `/` (unchanged) | Find a scholarship | Search / Apply |
| `/schemes/` | Find a government scheme you may qualify for | Open a scheme |
| `/schemes/[slug]/` | Understand the benefit and how to apply | Apply on the official portal, only when safe |

### Navigation

`Explore · Schemes · My Applications · About` - four items, under Hick's limit
of five. One nav item and one quiet home link. No second hero, no second
saturated button on `/`.

Home gets one line under the search strip: "Also: government schemes for
students, farmers and families ->". Text link, not a button.

### `/schemes/` index (v1)

- H1: "Government schemes for Pakistani citizens".
- One sentence: official schemes, linked to the government page that states the
  benefit and who can apply.
- **v1 has one category chip row only.** No filter panel, no search field.
- Cards: title, provider, one-line benefit, jurisdiction, status dot + label,
  last-checked date. Status spine reuses `--c-open`, `--c-soon`, `--c-shut`.
- Closed schemes stay in a Closed group with no Apply.

### `/schemes/[slug]/` (v1)

1. What you get - amount or benefit, and whether it is repayable.
2. Who can apply - province, age, income/registry, occupation, documents.
3. How to apply - steps and portal, only from the official page.
4. Deadline / status - a real date, "Rolling", or exactly "Not listed".
5. Where this comes from (N) - page-level sources and last-checked date.

Apply rules:
- `open` or `rolling` and an official application URL: one saturated Apply.
- `announced`: no Apply, explain the process is not published yet.
- `closed`: no Apply, explain it is closed, keep the guide.
- `stale`/404: hide Apply, say the official page could not be reached.

## 4. Data model

New file `src/lib/scheme-schema.ts`; it does not import or modify
`ProgramSchema`.

Enums:

- categories: `cash-relief`, `skills`, `loans`, `health`,
  `education-support`, `transport-fuel`, `farming`
- audiences: `students`, `youth`, `women`, `farmers`, `workers`, `families`,
  `widows-orphans`, `general`
- jurisdictions: `federal`, `punjab`, `sindh`, `khyber-pakhtunkhwa`,
  `balochistan`, `gilgit-baltistan`, `azad-jammu-kashmir`, `multiple`
- statuses: `open`, `rolling`, `upcoming`, `closed`, `announced`, `stale`

Fields:

```ts
SchemeSchema = z.object({
  schemeId: slug,
  title: string,
  provider: string,
  providerType: PROVIDER_TYPES,     // reuse gov | university | foundation | org
  country: "Pakistan",
  jurisdiction: SCHEME_JURISDICTIONS,
  category: SCHEME_CATEGORIES,
  audience: SCHEME_AUDIENCES[],     // at least 1

  benefit: {
    summary: string,
    type: "cash" | "loan" | "subsidy" | "training" | "device" |
          "health-cover" | "service" | "other",
    amountPkr: number | null,       // only a stated PKR number
    amountText: string | null,      // "Up to PKR 1,000,000"
    recurring: "one-off" | "monthly" | "quarterly" | "ongoing" | null,
    repayable: boolean,
  },

  eligibility: {
    provinces: string[],            // empty = all Pakistan
    ageMin: number | null,
    ageMax: number | null,
    gender: "any" | "women" | "men" | null,
    incomeBand: string | null,
    occupation: string[],
    registry: string[],
    cnicRequired: boolean,
    other: string[],
  },

  application: {
    mode: "online" | "offline" | "both" | "automatic" | null,
    url: HttpsUrl | null,           // official portal only
    portalName: string | null,
    steps: string[],
    documents: string[],
    fee: string | null,
  },

  status: SCHEME_STATUSES,
  dates: { opens, deadline, announcedOn },  // all nullable YYYY-MM-DD

  officialUrl: HttpsUrl,
  sources: ProgramSource[],         // reuse the page-level source type
  verification: "verified" | "unverified",
  lastChecked: DateStr,
  firstSeen: IsoDateTime,
  lastUpdated: IsoDateTime,
})
```

No `cycles` array. History is `status` + `lastChecked`; closed schemes stay in
the data folder and render in the Closed group. This avoids inventing an intake
round for a benefit that has none.

Null rules:

- No `amountPkr` unless the official page prints a number.
- A budget allocation ("Rs 83.92 billion") is not a per-person amount.
- No deadline unless the page states one; otherwise "Not listed".
- No "free" unless the page says free.
- `repayable: true` renders as "Repayable loan", never "cash award".

## 5. Publication gates

`schemeProblem(draft, pages)` must return null before anything is written.

1. Official host: a host in `pipeline/schemes-sources.json`, or a `gov.pk`
   subdomain linked from a government page. Aggregators are discovery only.
2. Two-page rule: two fetched official pages, or one page plus the official
   notification/PDF it links to.
3. Benefit evidence: the page states what the applicant receives. No benefit,
   no page.
4. Eligibility evidence: at least one concrete criterion. "All citizens" only
   if the page says so.
5. Application evidence: a stated process. None means `announced`, no Apply.
6. Pakistan scope: reject overseas-only, diaspora-only, staff-only, or
   foreign-national-only schemes.
7. Money discipline: `amountPkr` only from a stated PKR figure; otherwise
   `amountText` quoting the page; otherwise both null.
8. Date discipline: deadline only if stated. Rolling only if the page says
   applications are ongoing. Passed deadline means `closed`, no Apply.
9. Not a news page, tender, procurement notice, job ad, or login page. News can
   lead to the portal; it can never be a source.
10. Not a duplicate: match `officialUrl`, then normalised title + provider. A
    near-duplicate is rejected with the existing id.
11. No political content: official government/department pages only.
12. Loan vs grant: `repayable` true whenever the page says instalments.
13. No spam host: reject betting/casino/slot/lottery paths; quarantine a host
    after two such pages.
14. Portal roots with no facts are rejected, same as the scholarship rule.
15. Recheck monthly. Two consecutive 404s means `stale`; expired means
    `closed`; announced but never opened for six months means archived.

Precedence: study funding (tuition/stipend/scholarship) belongs to the
scholarship catalogue. Non-study benefits (cash, loan, device, training,
transport, health cover) belong to schemes. The existing PM Laptop Scheme stays
where it is to protect its URL and tracker entry, gets a "See also" link, and
is added to the scheme denylist.

## 6. Pipeline

Reuse `fetch.ts`, `host.ts`, `text.ts`, `html.ts`, `router.ts`, `ask.ts`,
`state.ts`, `commit.ts`, `report.ts`, and the `verifier.ts` pattern.

New:

```
scripts/pipeline/scheme-sources.ts
scripts/pipeline/scheme-discover.ts
scripts/pipeline/scheme-extract.ts
scripts/pipeline/scheme-verify.ts
scripts/pipeline/scheme-gate.ts
scripts/pipeline/scheme-publish.ts
scripts/pipeline/scheme-run.ts
pipeline/schemes-sources.json
pipeline/scheme-candidates.json
pipeline/prompts/scheme-discover.md
pipeline/prompts/scheme-extract.md
pipeline/prompts/scheme-verify.md
```

Stage order in a live run:

```
scholarship discovery (existing)
  -> scheme source health
  -> scheme discovery (index pages, optional search)
  -> scheme research (<=N seeds)
  -> verify -> gate -> publish -> commit
  -> scholarship research (existing)
```

Scheme work runs inside a hard 10-minute slice so it can never starve the
scholarship queue. It writes its own report fields and its own candidate file.
Commit message: `data: scheme <schemeId>`, which does not trip the
"already ran today" guard that counts `data: record run`.

Discovery keywords: `scheme|programme|program|initiative|card|loan|subsidy|
relief|kafaalat|stipend|training|skills|youth|kissan|farmer|sehat|health|
housing|solar|bike|motorcycle|petrol|fuel|wazifa|benefit`, with hard negatives
for `tender|procurement|career|job|login|signin|privacy|terms|news|press|
sports|betting|casino`.

Search queries (Phase 2 only, eight, twice a week): federal scheme, Sindh
scheme, Punjab scheme, BISP registration, NAVTTC training, Kissan card, Sehat
card, relief package. No query names a scheme that has not been verified.

## 7. Budget

Last measured full run: 89 checked, 24 published, 36 fetches, 84 model calls.
Steady ceilings: 180 calls/day, 40 discovery fetches, 12 search queries /
20 fetches, job 45 minutes (soft 35, hard 40).

Scheme stage caps:

| Item | Cap |
| --- | --- |
| AI calls | 24 per run |
| Fetches | 28 per run |
| Search | 8 queries, twice a week (~69/month) |
| Classify calls | 6 |
| Wall clock | 10-minute slice |
| New run total | <=108 calls, <=64 fetches |

Search allocation: Brave first, Tavily second, Exa 0 by default (its 300/month
cap stays for page text). No new accounts, no new paid providers.

Backfill: 30 schemes at ~8 calls each = ~240 calls and ~120 fetches, six per
day over five days.

Reclassify: `pipeline/state.json` stores only status and content hash, not
text, so a reclassify pass saves queries but still re-fetches. Use it on
NAVTTC, HEC and already-seen Punjab pages before adding new queries.

Kill switch: `PIPELINE_SCHEMES=0` (default until Phase 3). Missing scheme env
vars skip the stage at zero cost.

## 8. v1 scope (the anti-bloat cut)

Ship:

- `/schemes/` index with one category chip row.
- `/schemes/[slug]/` detail with the five sections.
- 15 verified schemes.
- One nav item, one home line, footer link.
- Sources, last-checked, Apply rules.
- Unit, e2e and design review.

Defer:

- Filter panel and search until 30+ schemes.
- Tracker until users ask; then `scheme:<id>` keys with a storage version bump.
- Daily discovery. Shadow mode only: the pipeline proposes, a human publishes.
- KP, Balochistan, AJK, GB until sources are verified.
- Announced schemes until the status UI is tested.

Drop:

- Category landing pages.
- News feed, comments, accounts.
- "All schemes" claims.
- Per-fact badges.
- New providers or paid tiers.

Anti-bloat contract:

- Home page grows by less than 1 KB and gets zero new JavaScript.
- No new npm package, font, image or colour token.
- No more than 3 new routes.
- v1 under 1,500 new lines.
- No scheme page without a benefit, an eligibility rule and a source.

## 9. Phases

### Phase 0 - Evidence and brief (complete 2026-12-15)

- `docs/scheme-sources.md` with 20+ candidates, live status and quoted
  evidence.
- `docs/design-brief-schemes.md` answering JOB / AUDIENCE / ONE ACTION / PROOF.
- Spam-path blocklist and NAVTTC cleanup.
- Runner check for the dead Sindh/PMYP sources.

Result: 3 complete sources, 6 partial, 2 excluded services, 8 dead hosts. The
12-source launch gate is not met. Phase 1 can start with the 3 complete seeds;
Phase 3 cannot publish until 12 complete sources exist.

### Phase 1 - Catalogue skeleton, 3 seeds (4-6 days)

- Schema, constants, loader, selectors.
- `writeSchemeFile` plus `npm run scheme:seed`, so seeds are written by code.
- Three seeds: Hunarmand, Parwaaz, one Punjab flagship detail.
- Index, detail, nav, home line, sitemap, tests, screenshots.

Acceptance: `npm run check`, build, e2e pass; rubric >=90; programs unchanged.

### Phase 2 - Pipeline shadow mode (4-6 days)

- Registry, prompts, extract, verify, gate, candidates.
- Golden fixtures: 3 accepts and 6 rejects.
- Reclassify pass.

Acceptance: dry run extracts the three known schemes exactly, all six rejects
fail for the intended reason, 0 writes, <=30 calls.

### Phase 3 - First live batch, 5 schemes (2-3 days)

- Publish and commit path, workflow env, one manual force run.
- Live audit at 360 and 1440.

Acceptance: 5 pages live, every fact traceable, 0 gate bypasses, no scholarship
regression.

### Phase 4 - Scale to 20-30 (5-8 days, only after v1 is clean)

- Twice-weekly discovery, monthly recheck.
- Filters and search.
- Optional tracker.
- KP, Balochistan, AJK, GB sources.

### Phase 5 - Maintenance (ongoing)

Monthly recheck, archive expired, quarantine dead hosts, review rejected
candidates, update docs.

## 10. Testing

- Unit: schema, status, filters, duplicate matching, each gate.
- Eval: golden fixtures through the real code; 3 accepts, 6 rejects.
- E2E: index, detail, Apply hidden when closed/announced, chips, 360 overflow.
- A11y: landmarks, tab order, 44x44, AA, reduced motion.
- Design: 360/768/1440 screenshots, rubric >=90.
- Regression: 93 program ids and their URLs unchanged.

Commands: `npm run check`, `npm run build`, `npm run test:e2e`,
`npm run design:shots`.

## 11. Risks

| Risk | Mitigation |
| --- | --- |
| Junk schemes (news, tenders, services) | Benefit evidence is mandatory |
| Official domain serves spam | Path blocklist, host quarantine, classifier rule |
| Dead provincial portals | Runner-side source health; archive dead sources |
| Announced but never opens | Status `announced`, no Apply, archive after 6 months |
| Duplicate with scholarships | Precedence rule and denylist |
| Quota creep | Twice-weekly search, caps, Exa excluded, kill switch |
| 45-minute overflow | 10-minute slice, split workflow above 38 minutes |
| Design drift | Brief gate, rubric, existing tokens only |
| Tracker breakage | Separate key namespace, versioned storage |
| SEO dilution | Separate titles, canonical self, sitemap |

## 12. Rollback

1. `PIPELINE_SCHEMES=0` stops all spend.
2. Remove nav/footer/home links; pages still build.
3. `git revert` scheme commits; `src/data/schemes/` is isolated.
4. Delete a wrong scheme JSON and its candidate; commit history is the audit.

## 13. Definition of done

- [ ] `/` unchanged and still the default scholarship page.
- [ ] `/schemes/` and detail pages show the four brief answers.
- [ ] Every scheme fact traceable to an official page in its source list.
- [ ] Missing deadline reads "Not listed"; missing amount "Not confirmed".
- [ ] Apply only for open/rolling with an official URL.
- [ ] Loans say "Repayable loan"; announced schemes say so.
- [ ] 360/768/1024/1440 clean; 44x44 targets; AA; reduced motion.
- [ ] `npm run check`, build, e2e, rubric >=90 with zero automatic fails.
- [ ] 93 scholarship programs, URLs and tracker entries untouched.
- [ ] Scheme spend bounded, kill switch works.

## 14. Open decisions

| # | Decision | Default taken |
| --- | --- | --- |
| 1 | Launch size | 15 verified schemes |
| 2 | Tracker | Phase 4, `scheme:<id>` keys |
| 3 | Repayable loans | Include, labelled |
| 4 | Announced schemes | Defer until status UI is tested |
| 5 | Discovery cadence | Twice a week |
| 6 | Nav label | "Schemes"; H1 "Government schemes" |
| 7 | Sindh/KP sources | Wait for runner verification |
| 8 | Site name | Keep "Scholarship Tracker"; revisit after Phase 4 |
