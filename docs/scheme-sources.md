# Government scheme sources - audit

Last checked: 2026-12-14/15. Checked by direct fetch from the development
machine. No search engine was available in this pass (the search API returned
HTTP 402), so every row below is a page that was opened, not a result that was
assumed.

## How a source earns a place

A scheme enters `pipeline/schemes-sources.json` as a **publishable** source only
when all four hold:

1. The URL returns 200 over HTTPS.
2. The page states the **benefit** in its own words.
3. The page states **who can apply**.
4. The page states **how to apply**, or says the benefit is automatic.

A page that only announces a budget, reports a meeting, or links to a portal is
discovery material, never a source.

## Phase 0 result

| Status | Count |
| --- | --- |
| Complete (benefit + eligibility + application) | **3** |
| Partial (benefit stated, one rule missing) | 6 |
| Excluded (service or commercial, not a benefit) | 2 |
| Dead or unreachable | 8 |

The 12-source launch gate is **not met**. The catalogue skeleton can be built
from the 3 complete schemes, but the live publication batch stays gated until
at least 12 complete sources exist. No scheme will be published from a partial
row.

## Complete sources

| Provider | URL | HTTP | Benefit | Eligibility | Application |
| --- | --- | --- | --- | --- | --- |
| BISP | `https://hunarmand.bisp.gov.pk/` | 200 | Skills training under the Benazir Hunarmand Programme | BISP Dynamic Registry, Matric minimum, age 18-40, one person per family, named districts | Registration at the nearest registration centre with original CNIC and an active mobile number |
| Government of the Punjab | `https://www.punjab.gov.pk/rahmat-card` | 200 | Widows Rs 100,000; Rs 25,000 per orphan child, maximum Rs 150,000 per family | Widows and orphans in Punjab, identified through the Punjab Socio-Economic Registry (PSER) | Web portal, mobile application, local Zakat and Ushr offices, helpline 1077 |
| Government of the Punjab | `https://www.punjab.gov.pk/apni-chat-mehfoz-chat-project` | 200 | Interest-free (0% markup) loan up to PKR 500,000 for repair, up to PKR 1,000,000 for an additional storey; repayment up to 9 years | Permanent resident of Punjab, valid CNIC, age 21-60 | Online application through the official ACAG portal with CNIC, land ownership/Fard and home photographs |

## Partial sources

| Provider | URL | HTTP | What is stated | What is missing |
| --- | --- | --- | --- | --- |
| Government of the Punjab | `https://www.punjab.gov.pk/parwaaz-card` | 200 | Interest-free loan up to PKR 1,000,000, repayable in instalments; CNIC, job offer through a BEOE-licensed OEP, clean credit history | The page says "visit the official website" but does not print the application URL |
| Government of the Punjab | `https://www.punjab.gov.pk/nigehban-card` | 200 | Rs 10,000 one-time cash assistance per family, Ramzan 2026, all districts, about 3.4 million families | No application path; distribution is described as doorstep delivery |
| Government of the Punjab | `https://www.punjab.gov.pk/special-initiative-cancer` | 200 | Up to PKR 1,000,000 per year for cancer treatment through a Special Initiative Card | No application path; empanelled hospitals are named |
| Government of the Punjab | `https://www.punjab.gov.pk/honorarium` | 200 | Rs 25,000 per month to about 70,000 registered imams | No application path; registration is with the Home Department |
| NAVTTC | `https://navttc.gov.pk/student/` | 200 | "Free Skills Training", NVQF certification, job placement support, Apply Now | No eligibility rule on the page; host is quarantined for spam paths |
| PSDF | `https://psdf.org.pk/umeed-skills-for-inclusion/` | 200 | Skills training for disabled and transgender people, stipend on completion | Eligibility and application are not in the page HTML |

## Discovery indexes (not fact sources)

| Provider | URL | HTTP | What it gives |
| --- | --- | --- | --- |
| Government of the Punjab | `https://www.punjab.gov.pk/flagship-projects` | 200 | Paginated index of flagship schemes and detail links |
| BISP | `https://www.bisp.gov.pk/` | 200 | Programme navigation; links to Hunarmand and savings |
| PSDF | `https://www.psdf.org.pk/` | 200 | 250+ trades, stipend on completion, named programmes |
| HEC | `https://www.hec.gov.pk/` | 200 | Student support pages already used by the scholarship registry |
| PMYP | `https://www.pmyp.gov.pk/` | 200, JS-only | "Digital Youth Hub"; only 8 links in HTML |

## Excluded

| Source | URL | Reason |
| --- | --- | --- |
| Maryam Ke Dastak | `https://www.punjab.gov.pk/maryam-ke-dastak` | 400+ paid facilitation services; a service, not a benefit scheme |
| ESwap | `https://www.punjab.gov.pk/eswap` | Fare-based electric bike rental; commercial service, not a subsidy |
| Honhaar | `https://www.punjab.gov.pk/honhaar-scholarships` | A news article about a scholarship; discovery only |

## Dead or unreachable

| Source | Result | Decision |
| --- | --- | --- |
| `https://www.ehsaas.gov.pk/` | DNS ENOTFOUND | Do not use; likely retired or renamed |
| `https://www.nadra.gov.pk/` | 403 | Never a fact source; use the implementing agency |
| `https://youth.sindh.gov.pk/` | DNS failure | Check on the GitHub runner |
| `https://ssp.sindh.gov.pk/` | DNS failure | Check on the runner |
| `https://www.sindh.gov.pk/` | Transport failure | Check on the runner |
| `https://www.peef.org.pk/` | Transport failure | Check on the runner |
| `https://seef.sindh.gov.pk/` | TLS chain error | Check on the runner |
| `pbm.gov.pk` | Repeated pipeline failures | Check on the runner |

## Host health warning

`pipeline/state.json` recorded 9 URLs on `navttc.gov.pk` whose paths are casino
and betting pages (`lucky31`, `hulusport`, `spinsy`, `betninja`, `1xbet`,
`nitrobet`, `bankonbet`, `snatch-casino`), all with HTTP 200. Either the site
was compromised or it serves injected pages. Phase 0 added a path blocklist to
the shared frontier and removed the 9 entries from the state cache. The host
stays quarantined for scheme discovery until a manual check clears it.

## Next evidence to collect (in order)

1. `https://www.bisp.gov.pk/` - a page for Benazir Kafaalat with benefit,
   eligibility and registration path. The home page is the only verified BISP
   entry so far.
2. Sehat Sahulat / Sehat Card - open the official page from a government index,
   not from a search result.
3. PSDF programme detail pages - the Umeed page hides its text from a simple
   fetch; open it in a browser or find the printable programme page.
4. NAVTTC eligibility - the student page states the benefit and an Apply link
   but no age or education rule.
5. Sindh sources - run the health check on GitHub Actions, because this
   machine cannot resolve four of the hosts.

Until those are opened, the launch list stays at 3 complete schemes and the
live batch remains blocked.

## Duplicate and precedence rules

- Study funding (tuition, stipend, scholarship) -> scholarship catalogue.
- Non-study benefit (cash, loan, device, training, transport, health cover) ->
  scheme catalogue.
- The Prime Minister's National Laptop Scheme stays in the scholarship
  catalogue to protect its URL and tracker entry. It gets a "See also" link and
  a scheme denylist entry.
- One scheme per official programme. Two providers describing the same scheme
  keep the implementing agency and mention the other in `eligibility.other`.
