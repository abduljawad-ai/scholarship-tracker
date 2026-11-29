# Free search and social APIs — what is actually usable

Date: 2026-11-29
Scope: which free or near-free search APIs and social/community APIs can help this project find scholarship pages, and which cannot. For each provider: what $0 buys, the rate limit, whether results may be stored, whether multiple accounts are allowed, and whether it can verify a fact. All web sources were accessed on 2026-11-29. No code, test, or data file was changed.

## Summary

| Provider | Role it could play | $0 allowance (Nov 2026) | Paid rate | Store results? | Multiple accounts? | Verdict |
| --- | --- | --- | --- | --- | --- | --- |
| Brave Search API | Discovery | $5 credit/month ≈ 1,000 queries | $5 / 1,000 | Only on a plan that grants storage rights | Not verified | **Best default** |
| Exa | Discovery + page text | $10 credit/month, resets monthly, no rollover | $4–$7 / 1,000 searches; $1 / 1,000 pages | Not verified (ToS body unread) | No: grant is per first team only | **Best semantic/PDF finder** |
| Tavily | Discovery + extract/crawl | 1,000 credits/month | Not verified | Not verified | No: one Account per Order Form | **Backup extractor** |
| Serper.dev | Discovery (Google SERPs) | 2,500 queries, one-off | $1 / 1,000 | Not verified | **Explicitly banned** | Cheap but ToS-fragile |
| SerpAPI | Discovery (Google SERPs) | 250 searches/month | $25 / 1,000 | Not verified | Not verified | Smallest free tier |
| Google CSE | — | Closed to new customers | — | — | — | **Dead** |
| Bing Web Search | — | Retired 2025-08-11 | — | — | — | **Dead** |
| Common Crawl | Bulk discovery | Free | $0 | Yes, with conditions | n/a | Useful, stale |
| Wayback CDX | Historical URL discovery | Free | $0 | Yes, with conditions | n/a | Useful, historical only |
| Reddit | Leads | No usable free tier at scale | Fees reserved | Deletion duty | Banned (circumvention) | **Skip** |
| X | Leads | None found | $0.005 / Post read | Restricted | Banned (circumvention) | **Skip** |
| Meta / Facebook | Leads | None | — | **Banned for eligibility use** | Banned | **Legally unsafe** |
| YouTube Data | Leads | 10,000 units/day | — | Deleted on termination | Banned (circumvention) | Marginal |
| Telegram | Leads | No public search API | — | — | — | **Unverified / skip** |
| Discord | Leads | No public search API | — | Restricted | Banned | **Skip** |
| LinkedIn | Leads | No public search API | — | — | — | **Skip** |

- Brave is the only provider where the free allowance, the price, the rate limit, and the storage rule are all stated on one page in plain language [1]. Its $5/month credit is 1,000 searches, and it runs its own index rather than reselling Google [1][2].
- Exa gives the most free credit and the only cheap page-text endpoint ($1 per 1,000 pages), which matters because the pipeline needs the page body, not just the link [3][4]. Its monthly grant goes only to a user's first team, so extra accounts do not multiply it [3].
- Tavily is the best documented fallback: 1,000 credits/month, and the credit cost of each endpoint is published down to "1 credit per 5 URLs" for extract [5][6].
- Serper is the cheapest per query ($1 per 1,000) but its terms ban a second account outright [7][8]. SerpAPI's free tier is only 250 searches/month [9].
- Google Custom Search is closed to new customers and shuts down 2027-01-01; Bing Web Search was retired 2025-08-11. Neither can be part of any plan [10][11].
- Common Crawl and Wayback CDX are free and unlimited in principle, but Common Crawl's terms say "you may not rely on any Crawled Content", and Wayback only knows URLs someone already crawled [12][13][14].
- Every social API is either closed to search, priced per read, or contractually hostile. Meta's Platform Terms specifically forbid using Platform Data "to make eligibility determinations about people, including for ... education opportunities" [15] — that is this product's core feature.
- No search API verifies anything. They return links and snippets. The quote that makes a fact `verified` still has to come from the official page or PDF.

## How to read this note

- **Discovery** means "find a URL I did not know about". **Enrichment** means "give me the text of that URL". **Verification** means "prove this claim is true". Only the first two are for sale.
- "Free allowance" is the monthly grant. "Rate limit" is queries per second or per day. They are different constraints; a provider can give plenty of credit and still throttle you.
- A snippet is not evidence. Search results are leads; the official page is the source. This follows `AGENTS.md` §1.
- Where a page could not be fetched, the row says **unverified** rather than guessing. Two items stayed unverified: Brave's terms-of-service body, and Telegram's bot documentation (the host timed out on every attempt).

## 1. Brave Search API

### What $0 buys

- The pricing page states "$5 per 1,000 requests" and "Includes $5 in free credits every month" [1]. At that rate the monthly credit is about 1,000 requests.
- Billing is prepaid credits with no subscription [1].
- A credit card is required even for the free credits, and the page explains why: "The credit card requirement serves as an anti-fraud measure to protect Brave from bad actors who want to abuse the API. For users who only plan to use the free monthly credits, the card is only used to confirm your identity and will not be charged" [1].
- Brave publishes 50 queries per second for the Search plan [1]. The free plan's QPS is not stated on that page; treat it as unverified.

### Storage and republishing

This is the clearest storage rule of any provider, and it is a no:

> "If you would like to store the API results in part or whole (for example, to train or tune an LLM), you will need to subscribe to a plan that explicitly grants storage rights. Plans with storage rights grant special permissions which are not covered in the general Terms of Service." [1]

And on copyright:

> "The Brave Search API does not grant any rights to third-party content such as webpages. Customers who access URLs displayed in the Brave Search API must ensure their access to those webpages complies with the copyright terms of the page publishers." [1]

Practical reading: use Brave to *find* URLs, then fetch and store the official page under its own terms. Do not build a mirror of Brave's snippets or results. The terms-of-service body itself could not be fetched this session (404 on three paths), so the exact wording of the storage clause is **unverified**; the FAQ answer above is the published statement.

### Traps

- The free tier is a credit, not a quota. If you spend it in a week, you are done until the 1st.
- The card requirement means "just make another account" is not free — it is another card, which is exactly what the anti-fraud check is looking for.
- Brave's index is independent, which is good for spam resistance but means coverage of small Pakistani government sites may be thinner than Google's. Test against a known list of `.gov.pk` and `.edu.pk` pages before committing.

### Verdict

Primary discovery provider. Best combination of price, published limits, and clean terms. Never a source of fact.

## 2. Exa

### What $0 buys

- Starter plan: $10 in credits on signup, and the balance "resets to $10 on the 1st" of each month, with no accumulation [3]. There is also a one-time $10 onboarding bonus [3].
- Only a user's **first team** receives the monthly grant; additional teams do not [3]. That is the structural answer to "can I just make more accounts".
- Rate limits: 10 QPS on Starter, 5 QPS for deep search, 100 QPS for `/contents` [4]. The limit is per team, shared across all API keys [4].
- At zero credits the API returns HTTP 402 [4].

### What it costs after the credit

- `/search` with `lite`: $4 per 1,000 searches. `auto` and `fast`: $7 per 1,000. Deep search: $12–$15 per 1,000 [3].
- `/contents`: $1 per 1,000 pages [3].
- `/answer`: $5 per 1,000 [3].
- Exa Snapshot is not included on Starter [3].

### Fit

Exa is a neural/semantic index. It is good at "find pages that look like a scholarship announcement" and at pulling clean text from a PDF, which is the expensive part of this pipeline. It is worse than a keyword engine at "find every page on `*.gov.pk` that mentions this scheme".

The $10/month buys roughly 2,500 lite searches, or 1,400 auto searches, or 10,000 content pages — and the page-text budget is the one that matters, because the pipeline needs the body to quote from.

### Traps

- The credit does not roll over. Unused credit is lost on the 1st.
- 10 QPS is team-wide. Parallel workers share it.
- Exa's terms of service are served as a PDF that could not be parsed here, so its storage and republishing terms are **unverified**. Do not assume they are more permissive than Brave's.

### Verdict

Best secondary discovery provider and the cheapest way to get page text. Use it for semantic queries and PDF extraction, not for exhaustive domain sweeps.

## 3. Tavily

### What $0 buys

- Researcher plan: 1,000 credits per month, no credit card, reset on the 1st [5].
- Credit costs are published per endpoint [6]:
  - basic search: 1 credit; advanced search: 2 credits
  - extract: 1 credit per 5 URLs on basic
  - map: 1 credit per 10 pages
  - crawl: map cost + extract cost
  - research: 4–250 credits (mini) or 15–250 credits (pro)

So 1,000 credits is 1,000 basic searches, or 500 advanced searches, or 5,000 extracted URLs at the basic extract rate.

### Multiple accounts

The terms are explicit and unfriendly to the idea:

> each Order Form gives access to "a single Account only", and additional Accounts "may require the issuance of a separate Order Form and may incur additional charges" [7]

The API key and Agent Key "may not be transferred, assigned, shared, or otherwise made available to any third party", and the terms prohibit circumventing or exceeding limits [7].

### Storage

Section 6.5 of the terms permits Tavily to use Customer Input and Output to train its models [7]. That is a data-handling fact worth knowing before sending page text through it. Whether *you* may store and republish results is **unverified** — the terms do not grant an obvious storage right, and the pricing page does not address it.

### Verdict

Good backup for extract/crawl, with the best-documented credit arithmetic. Not a primary, and not a place to send anything sensitive.

## 4. Serper.dev

- 2,500 free queries, no credit card [8].
- Starter: $50 for 50,000 credits, i.e. $1.00 per 1,000 queries. Credits are valid for 6 months. 50 QPS [8].
- Serper resells Google SERP results. That gives the best coverage of obscure `.gov.pk` pages, and the worst terms position.

The terms ban two things that matter here, in their own words [8]:

> "Register more than one account at any point in time"

> "Attempt to circumvent any restrictions or limits placed on your Serper API key or account"

### Verdict

Cheapest per query and the best coverage, but the free tier is one-off and the multi-account ban is unambiguous. Usable as a single paid account if coverage justifies it; not usable as a quota strategy.

## 5. SerpAPI

- Free plan: $0, 250 searches per month, 50 searches per hour throughput [9].
- Starter: $25/month for 1,000 searches [9].

250 searches/month is enough for a manual spot-check, not for a pipeline. Its terms on multiple accounts and on storing results were not fetched and are **unverified**.

### Verdict

Only worth it if a specific Google-only query cannot be answered by Brave or Exa.

## 6. Google Programmable Search / Custom Search JSON API — dead

- Closed to new customers [10].
- Existing customers may continue "until January 1, 2027", after which the API shuts down [10].
- Free tier for existing users: 100 queries per day; then $5 per 1,000 up to 10,000 queries per day [10].

### Verdict

Do not build on it. Even a working key has a hard end date five weeks away.

## 7. Bing Web Search API — dead

- Retired on 2025-08-11 and decommissioned; no new signups [11].
- Microsoft's migration path is "Grounding with Bing Search" inside Azure AI Agents, which is an agent feature, not a general web-search API [11].
- The old overview page is flagged `is_retired: true` [11].

### Verdict

Excluded. Any tutorial recommending it is out of date.

## 8. Common Crawl — free bulk discovery, with a hard warning

- Index and data downloads are free [12].
- The terms ask you not to overload the service: "Please do not overload the URL index server" [12].
- §2(l) prohibits collecting or harvesting personal information separately from the Crawled Content [12].
- §3 says "you may not rely on any Crawled Content" [12].
- §9 indemnification explicitly contemplates AI/ML use of Crawled Content [12].

### Fit

Useful for "which domains exist that mention scholarship-like paths", not for facts. The crawl is weeks-to-months old, so it cannot tell you a deadline is open today. The "may not rely" clause is the reason it can never back a published fact.

## 9. Wayback CDX — free historical URL discovery

Verified query surface from the CDX server README [13]:

- `url=` is the only required parameter. `matchType=` accepts `exact`, `prefix`, `host`, `domain`; a trailing `/*` implies prefix and a leading `*.` implies domain.
- `output=json`, `fl=` for field selection, `from=`/`to=` for date ranges, `filter=field:regex`, `collapse=` for de-duplication.
- `limit=N` returns the first N; `limit=-N` returns the last N.
- `showResumeKey=true` plus `resumeKey=` continues a query without re-reading from the start.
- `page=`/`pageSize=`/`showNumPages=true` paginate; page size on archive.org is 50 zipnum blocks, at most about 3,000 results per page.
- A single query is capped at 150,000 rows by default [13].

Politeness rules from the Internet Archive's bot guide [14]:

- Every automated request must send a descriptive User-Agent naming the tool, its version, and — for AI agents — the model.
- Honour `429` and `Retry-After`; add delays between bulk requests; cache responses; prefer bulk endpoints.

### Fit

This is how you discover that a scholarship page *used to exist* at a URL, or catch a scheme that was announced last year and will reopen. It cannot tell you what the page says now. It also only knows URLs that were already captured, so it is not a discovery index for new pages.

## 10. Social and community sources

The short version: none of these are a usable free discovery API for official scholarship information, and three of them are contractually hostile to this product.

### Reddit

The Data API Terms grant a licence to copy and display User Content only as needed to run the app, and prohibit training ML/AI models on it without the rightsholder's permission [16]. §3.2 prohibits circumventing or exceeding call limits; content not required for the approved use must be deleted; commercial use or research beyond the rate limits requires a separate agreement, and fees are reserved [16].

The actual request limit is **unverified**: Reddit's help pages returned 403 and the developer docs point at "API access rules" without a number. The commonly cited 100 queries per minute could not be confirmed from a primary source.

Verdict: skip. No free tier at pipeline scale, a training prohibition, and a deletion duty that conflicts with keeping a permanent archive.

### X

- Current docs show pay-per-usage credits, not a free tier [17].
- Post read: $0.005 per resource. User read: $0.010 [17].
- Capped at 3 million Post reads per monthly billing cycle [17].
- $20 in free credits on first card and first purchase; auto-recharge match up to $50 [17].

Verdict: skip. At $0.005 per Post, scanning a hashtag is a paid product, and there is no free tier to fall back on.

### Meta / Facebook

This is the one with a direct legal conflict. The Platform Terms (last updated 2026-02-03) prohibit processing Platform Data:

> "to make eligibility determinations about people, including for ... education opportunities" [15]

They also prohibit selling, licensing, or purchasing Platform Data, and require prompt deletion [15].

Verdict: do not use, at all. An eligibility matcher is precisely the prohibited use. Whether Graph API group search is even available to a new app is **unverified**, but it does not matter.

### YouTube Data API

- Default quota: 10,000 units per day [18].
- `search.list` sits in its own bucket of 100 calls per day at 1 unit each [18].
- You must not exceed or circumvent quotas; API Data is owned by YouTube and must be deleted on termination [19].

Verdict: 100 searches/day is not nothing, but video is a poor source for a deadline. Marginal.

### Telegram

Every attempt to reach `core.telegram.org` and `telegram.org` timed out. The Bot API's documented behaviour — that a bot only receives updates from chats it has been added to, with no public channel search — is **unverified** in this session and is stated here as an expectation, not a fact.

Verdict: skip, and re-check before relying on the claim.

### Discord

- The developer licence is limited to operating your application.
- You must not exceed rate or call limits, or use the APIs in ways "not in accordance with the applicable Documentation" [20].
- API Data may not be shared with third parties except service providers, legal requirement, or user direction, and must be deleted when no longer necessary or on termination [20].

Verdict: skip. No public server-content search, and a deletion duty.

### LinkedIn

- All requests are rate limited per 24-hour UTC day, at both application and member level [21].
- The standard limits are not published; they are visible only in the Developer Portal's analytics [21].
- Exceeding them returns `429` [21].

Verdict: skip. No public search API, unpublished limits, and partnership-gated access.

## 11. The four questions

### 11.1 Discovery, enrichment, or verification?

| Stage | Who can do it | Who cannot |
| --- | --- | --- |
| Discovery | Brave, Exa, Serper, SerpAPI, Common Crawl, Wayback CDX, sitemaps, RSS, official portals | Every social API in practice |
| Enrichment (text of a known URL) | Direct fetch, Exa `/contents`, Tavily extract/crawl | Social APIs (terms forbid bulk copying) |
| Verification | The official page or PDF, read by a human or an LLM | **All of them** |

Search APIs are a way to find candidate URLs faster. They are never the reason a fact is labelled `verified`. A snippet that says "last date 15 December" is a lead that sends someone to the official PDF — it is not the fact.

### 11.2 Do multiple free accounts or keys increase the quota, and do the terms allow it?

Technically, several providers hand out per-account grants: Exa $10/month, Tavily 1,000 credits/month, Brave $5/month, SerpAPI 250 searches/month. So the arithmetic of "more accounts = more quota" is real.

Contractually, it does not survive contact with the terms:

- **Serper** bans it in one sentence: "Register more than one account at any point in time" [8].
- **Tavily** requires a separate Order Form per Account and forbids sharing a key with any third party [7].
- **Exa** gives the monthly grant only to a user's first team, which closes the loophole by design rather than by prohibition [3].
- **Brave** requires a card for the free credits as an anti-fraud measure, so each extra account is another identity check [1].
- **Reddit, X, YouTube, Meta, Discord** all prohibit circumventing or exceeding limits [15][16][18][19][20].

Answer: **no, and do not try.** The honest options are one account per provider, or pay. Rotating keys to evade a quota is the same act as exceeding it, and it would put the project's access — and its credibility — at risk for a few hundred extra queries.

### 11.3 Best accuracy per dollar, weighed against noise and legal risk

- **Brave** — best overall. $5 per 1,000 after a $5/month credit, 50 QPS on the paid plan, own index, clean and readable storage rule. The risk is coverage of small official sites, which should be measured before launch.
- **Exa** — best value for the part that is actually expensive: page text at $1 per 1,000 pages, plus semantic search for PDFs. Its weakness is precision on "give me every page on this domain".
- **Tavily** — solid, well-documented backup. Slightly worse terms position than Brave because output may be used for training [7].
- **Serper / SerpAPI** — best raw coverage because the results are Google's, and the cheapest per query at Serper's $1 per 1,000. The cost is terms fragility: a one-off free tier, an explicit multi-account ban, and a business model that depends on scraping.
- **Common Crawl / Wayback** — free and legally the safest for *discovery*, because the terms are public and explicit. They are also the stalest, and Common Crawl says outright that you may not rely on its content [12].
- **Social APIs** — worst on every axis. Paid per read or closed, noisy, and in Meta's case directly prohibited for eligibility work [15].

A reasonable order of spend: official portals, sitemaps and RSS first (free, authoritative, already in the prior note), then Brave, then Exa for PDFs and semantic gaps, then Tavily as fallback. Serper only if a coverage test proves Brave and Exa miss real schemes.

### 11.4 What must stay manual and official-source-only

These may never be taken from a search result, snippet, or social post:

- the deadline, and whether the cycle is open, upcoming, or closed
- the eligibility criteria (degree level, domicile, income, age, gender, institute)
- the apply URL
- the required documents and the attestation rules
- contact details and the issuing office
- the cycle's status label (`verified` / `provisional` / `unverified`)

The pipeline's job is to surface a candidate URL and the page text. A human or an LLM then reads the official page or PDF and records the quote. If the quote is missing, the fact is not published, and an unverified deadline renders as "not confirmed" rather than a date — per `AGENTS.md` §1.

## 12. What I would not use

- **Bing Web Search API** — retired 2025-08-11, no new signups [11].
- **Google Custom Search JSON API** — closed to new customers, shuts down 2027-01-01 [10].
- **Meta / Facebook Graph** — terms forbid eligibility determinations for education opportunities, which is the product [15].
- **X API** — no free tier found; $0.005 per Post read [17].
- **Reddit Data API** — no free tier at pipeline scale, training prohibition, deletion duty [16].
- **LinkedIn** — no public search, unpublished limits [21].
- **Telegram and Discord** — no public content search; Discord also imposes a deletion duty [20].
- **Scraping DuckDuckGo HTML, public SearXNG instances, or Google result pages** — already ruled out in the 2026-11-27 discovery note, and unchanged.
- **Any multi-account or key-rotation scheme** — banned by Serper outright, and by Tavily, Exa, Brave, Reddit, X, YouTube, Meta, and Discord in substance.

## 13. Recommendation

1. Keep official portals, sitemaps, and RSS as the first discovery layer. They are free, authoritative, and need no vendor.
2. Add **Brave Search API** as the general web discovery layer, one account, $5/month credit. Budget $5–$25/month if the credit runs out.
3. Add **Exa** for semantic queries and for `/contents` page text, one team. Spend the $10 credit on page extraction rather than on more searches.
4. Keep **Tavily** as the documented fallback for extract/crawl, one account.
5. Use **Wayback CDX** to catch schemes that existed last year and will reopen. Send a descriptive User-Agent and respect the 150,000-row cap and the pagination guidance [13][14].
6. Use **Common Crawl** only to widen the domain list. Never to support a fact [12].
7. Do not build anything on social APIs. If a lead appears on social media, treat it as a pointer to an official page and verify there.

## Sources

1. Brave, "Search API — pricing and FAQ" — https://brave.com/search/api/
2. Brave, "Search API FAQ: what other web search API options can Brave complement or replace" (same page, structured data) — https://brave.com/search/api/
3. Exa, "Pricing" — https://exa.ai/pricing
4. Exa, "Billing and Rate Limits" — https://docs.exa.ai/reference/rate-limits
5. Tavily, "Pricing" — https://www.tavily.com/pricing
6. Tavily, "Credits & Pricing" — https://docs.tavily.com/documentation/api-credits
7. Tavily, "Terms of Service" (last updated 2026-05-04) — https://www.tavily.com/terms
8. Serper.dev, homepage and "Terms of Service" — https://serper.dev/ and https://serper.dev/terms
9. SerpAPI, "Pricing" — https://serpapi.com/pricing
10. Google, "Custom Search JSON API overview" — https://developers.google.com/custom-search/v1/overview
11. Microsoft, "Bing Search API retirement" — https://learn.microsoft.com/en-us/lifecycle/announcements/bing-search-api-retirement
12. Common Crawl, "Terms of Use" (last updated 2024-03-07) and index — https://commoncrawl.org/terms-of-use and https://index.commoncrawl.org/
13. Internet Archive, "Wayback CDX Server API" README — https://github.com/internetarchive/wayback/tree/master/wayback-cdx-server
14. Internet Archive, "Bots, LLMs, and Automated Access" — https://archive.org/developers/bots.html
15. Meta, "Platform Terms" (last updated 2026-02-03) — https://developers.facebook.com/terms/
16. Reddit, "Data API Terms" — https://redditinc.com/policies/data-api-terms
17. X, "X API pricing" — https://docs.x.com/x-api/getting-started/pricing
18. Google, "YouTube Data API quota cost" — https://developers.google.com/youtube/v3/determine_quota_cost
19. YouTube, "API Services Terms of Service" — https://developers.google.com/youtube/terms/api-services-terms-of-service
20. Discord, "Developer Terms of Service and Policy" — https://support-dev.discord.com/hc/en-us/articles/8562894815383
21. LinkedIn, "Rate limits" — https://learn.microsoft.com/en-us/linkedin/shared/api-guide/concepts/rate-limits

Internal cross-references (not primary sources): `docs/research/2026-11-27-agentic-scholarship-discovery.md` (sitemaps, RSS, discovery playbook) and `docs/research/2026-11-28-free-ai-provider-limits.md` (earlier Exa/Tavily/Brave figures).

### Unverified in this note

- Brave's terms-of-service body: three URL paths returned 404 and the API dashboard host failed to load. Only the pricing-page FAQ answers on storage and copyright are quoted.
- Telegram Bot API behaviour: `core.telegram.org` and `telegram.org` timed out on every attempt.
- Reddit's numeric rate limit: help pages returned 403; the developer docs do not publish a table.
- Exa's terms of service: served as a PDF that could not be parsed, so its storage and republishing terms are unknown.
- Tavily's paid prices, and whether Tavily grants a storage right for results.
- SerpAPI's terms on multiple accounts and on storing results.
- Facebook Graph API group-search availability for a new app.
