# Government scheme sources - audit

Last checked: 2026-12-14. Checked by direct fetch from the development machine.
No search engine was available in this pass (search API returned HTTP 402), so
every row below is a page that was opened, not a result that was assumed.

## How a source earns a place

A source enters `pipeline/schemes-sources.json` only when all four hold:

1. The URL returns 200 over HTTPS.
2. The page states the **benefit** in its own words.
3. The page states **who can apply**.
4. The page states **how to apply**, or says the benefit is automatic.

A page that only announces a budget, reports a meeting, or links to a portal is
discovery material, never a source.

## Verified today

| Provider | URL | HTTP | Evidence on the page | Use |
| --- | --- | --- | --- | --- |
| Government of the Punjab | `https://www.punjab.gov.pk/flagship-projects` | 200 | Paginated index: Rahmat Card, Ramzan Nigehban Card, Parwaaz Card, Apni Chhat, cancer initiative, Dastak, and more | Discovery index |
| Government of the Punjab | `https://www.punjab.gov.pk/parwaaz-card` | 200 | "Interest-free loans of up to PKR 1,000,000 (repayable in easy monthly installments)" for pre-departure costs | Seed candidate |
| Government of the Punjab | `https://www.punjab.gov.pk/honhaar-scholarships` | 200 | News article dated 14 Dec 2026: 178,000 students, Rs 83.92bn | Discovery only - a news page is not a source |
| BISP | `https://hunarmand.bisp.gov.pk/` | 200 | BISP Dynamic Registry required, Matric minimum, age 18-40, one person per family, named districts, registration centres | Seed candidate |
| BISP | `https://www.bisp.gov.pk/` | 200 | Programme navigation; links to Hunarmand and savings | Discovery index |
| NAVTTC | `https://www.navttc.gov.pk/` | 200 | Training batches, assessments, "Apply for Trainings" | Candidate, host caution |
| PSDF | `https://www.psdf.org.pk/` | 200 | Trainings across 250+ trades, "stipend on completion" | Candidate |
| HEC | `https://www.hec.gov.pk/` | 200 | Student support pages already used by the scholarship registry | Cross-link / monitor |
| PMYP | `https://www.pmyp.gov.pk/` | 200, JS-only | "Digital Youth Hub"; only 8 links in HTML | Needs an API or browser path |
| Government of the Punjab | `https://www.punjab.gov.pk/maryam-ke-dastak` | 200 | 400+ paid facilitation services | **Excluded** - a service, not a benefit |

## Not usable

| Source | Result | Reason |
| --- | --- | --- |
| `https://www.ehsaas.gov.pk/` | DNS ENOTFOUND | Domain does not resolve. Likely retired or renamed. |
| `https://www.nadra.gov.pk/` | 403 | Blocks bots. Never a fact source; use the implementing agency. |
| `https://youth.sindh.gov.pk/` | DNS failure | Verify on the GitHub runner before any decision. |
| `https://ssp.sindh.gov.pk/` | DNS failure | Same. |
| `https://www.sindh.gov.pk/` | Transport failure | Same. |
| `https://www.peef.org.pk/` | Transport failure | Same. |
| `https://seef.sindh.gov.pk/` | TLS chain error | Same. |
| `https://www.navttc.gov.pk/` (9 paths) | 200 | Casino/betting pages recorded in `pipeline/state.json`. Host is quarantined for scheme discovery. |

## Host health warning

`pipeline/state.json` recorded 9 URLs on `navttc.gov.pk` whose paths are
casino and betting pages (`lucky31`, `hulusport`, `spinsy`, `betninja`,
`1xbet`, `nitrobet`, `bankonbet`, `snatch-casino`), all with HTTP 200. Either
the site was compromised or it serves injected pages. The scheme crawler must
never fetch or classify them. Phase 0 adds a path blocklist to the shared
frontier so they are rejected before a request is made.

## Candidate launch list

These are the names that appear on official pages. A name is not a published
scheme until its own page passes all four rules above.

| Scheme | Provider | Status |
| --- | --- | --- |
| Benazir Hunarmand Programme | BISP | Evidence complete enough to draft |
| Hunarmand Naujawan Parwaaz Card | Government of the Punjab | Benefit verified; application path still to confirm |
| Rahmat Card Program | Government of the Punjab | Index entry verified; detail page to open |
| Ramzan Nigehban Card | Government of the Punjab | Index entry verified; detail page to open |
| Apni Chhat, Mehfooz Chhat | Government of the Punjab | Index entry verified; detail page to open |
| PSDF skills training | PSDF | Homepage verified; a specific course/stipend page to open |
| NAVTTC training | NAVTTC | Homepage verified; host quarantined until cleaned |
| Benazir Kafaalat | BISP | BISP home verified; specific page to open |
| Sehat Sahulat / Sehat Card | Federal / Punjab | No official page opened yet |
| Punjab Kissan Card | Government of the Punjab | Only a login page found; program page needed |
| Bike / petrol / fuel schemes | - | **No official page found.** Do not list until one states benefit, eligibility and application |

The launch target is 15. Today only four rows have enough evidence to draft a
page (Hunarmand, Parwaaz, and two Punjab cards once their detail pages are
opened). The rest are candidates, not claims.

## To verify on the runner

The following hosts must be checked from GitHub Actions, not from this
machine, because the local network cannot reach them:

- `sindh.gov.pk`, `youth.sindh.gov.pk`, `ssp.sindh.gov.pk`, `seef.sindh.gov.pk`
- `peef.org.pk`, `punjabhec.gov.pk`
- `pbm.gov.pk` (Pakistan Bait-ul-Mal; the pipeline recorded failures)
- `mepma.gos.pk`, `sindhhec.gov.pk`

A host that fails three consecutive checks is marked `archived` in
`pipeline/schemes-sources.json` with the failure date, never silently kept.

## Duplicate and precedence rules

- Study funding (tuition, stipend, scholarship) -> scholarship catalogue.
- Non-study benefit (cash, loan, device, training, transport, health cover) ->
  scheme catalogue.
- The Prime Minister's National Laptop Scheme stays in the scholarship
  catalogue to protect its URL and tracker entry. It gets a "See also" link and
  a scheme denylist entry.
- One scheme per official programme. Two providers describing the same scheme
  keep the implementing agency and mention the other in `eligibility.other`.
