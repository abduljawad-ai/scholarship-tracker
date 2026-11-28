# Free AI and search provider limits — research findings

Date: 2026-11-28
Scope: what six providers actually give at $0 in November 2026, whether each can serve as an independent second verifier to Groq, whether it can extract structured JSON from a 20,000–30,000-character page, and how many 5,000-token calls that buys. All web sources were accessed on 2026-11-28. No code or other file was changed.

## Summary

| Rank | Provider | Role | $0 in Nov 2026 | 5k-call capacity | Verdict |
| --- | --- | --- | --- | --- | --- |
| 1 | Gemini 4 Hydrogen | Verifier / long-page extractor | Yes, free tier | Not published; read AI Studio | Best quality and context; opaque quota |
| 2 | Cloudflare Workers AI, Gemma 4 26B | Second verifier / fallback | Yes, 10,000 neurons/day | ~169/day at 5k in + 500 out | Best published budget; ZDR |
| 3 | OpenRouter, ERNIE 5.5 Flash free | Third opinion | Yes, 50 RPD; 1,000 RPD after $10 lifetime | 50/day, or 1,000/day after $10 | Preview model; training routing |
| 4 | Alibaba Model Studio, Qwen3.8 Flash | One-off bake-off | 90-day, 1M-token trial | ~180 calls total, ~2/day | Not a renewable free tier |
| 5 | Mistral | None | No API at $0 | 0 | Free plan is chat/Vibe/Studio only |

Exa is not ranked in this table because it is a search API, not a model. It is covered in section 6 and compared with Tavily in section 8.

- Gemini is the only free provider that combines a 1M-token context, structured outputs, PDF input, and a different vendor from Groq. Its free-tier RPM/TPM/RPD for general models are not published; the docs send you to AI Studio [1]. Free-tier content is used to improve Google products, and human reviewers may read prompts [2][4].
- Cloudflare is the best published-budget fallback: 10,000 neurons/day, 256k context, zero data retention, and about 169 calls/day at 5,000 input + 500 output tokens [19][21]. That nearly covers the pipeline's 180-call daily cap on its own, so it cannot also absorb many retries [30].
- OpenRouter's free tier is 20 RPM and 50 RPD until you have bought 10 credits all-time; then it is 1,000 RPD [9]. ERNIE 5.5 Flash free is the best JSON candidate, but it is a preview and free models may route to providers that train [10][11].
- Alibaba is a 90-day, 1M-token-per-model trial, not a daily free tier. At 5,000 input + 500 output per call it is about 180 calls total, or 2/day [12].
- Mistral has no free API. The free plan is for chat, Vibe, and Studio; creating API keys requires billing activation and pay-as-you-go [7][8].
- Exa is the best free search option: $10 credits/month, 2,500 lite searches or 10,000 content pages, 10 QPS [16][17]. Tavily Researcher is the backup at 1,000 credits/month [23][25]. Neither is a verifier.

## How to read the numbers

- A 20,000-character page is roughly 5,000 tokens; a 30,000-character page is roughly 7,500 tokens at four characters per token. The capacity unit below is **5,000 input tokens + 500 output tokens**. For a 30,000-character page, add about 2,500 input tokens; Cloudflare drops from 169 to 122 calls/day, and Alibaba drops from 181 to 125 calls total.
- "Independent verifier" means a different vendor and a different model family from Groq, able to return a structured verdict on the same evidence. A second API key on the same vendor does not count.
- Free-tier numbers are a snapshot. Providers change models and quotas without notice; the live console or API is the authority.
- "RPD" is requests per day, "RPM" is requests per minute, and "TPM" is tokens per minute.

## 1. Gemini 4 Hydrogen

### What $0 buys

- The free tier includes Gemini 4 Hydrogen, Gemini 3.8 Flash, Gemini 3.6 Flash, and Gemini 3.5 Flash-Lite. Gemini 4 Carbon, Argon, and Neon are explicitly not available on the free tier [2].
- Hydrogen has a 1,048,576-token context window, 65,536 default synchronous output (up to 1,048,576 with long decode), and accepts text, image, video, audio, and PDF input [3].
- Structured outputs, function calling, code execution, URL context, and PDF input are supported [3].
- Free-tier input and output are "Free of charge"; the free tier does **not** include Grounding with Google Search [2]. You must fetch pages yourself.
- The docs describe mobile verification, not billing, as the free-tier gate: some free-tier projects must be verified with a physical Android phone or iPhone [5].

### Independent second verifier?

Yes, the strongest of the six. Google is a different vendor from Groq, and Hydrogen is a different model family. It can read the same page and return a structured verdict. The pipeline already lists Gemini first for `verify` and `extract-long` [29].

The caveat is routing. If Groq extracted the page, Gemini is independent. If Gemini extracted the page, the verifier must be Cloudflare or OpenRouter, not Groq. The router's `exclude` option exists for exactly this case [29].

### JSON from a 20k–30k character page?

Yes. Structured outputs are supported [3], and 20,000–30,000 characters is roughly 5,000–7,500 tokens, far inside the 1M context. PDF input matters for prospectuses and scholarship brochures, which are often PDFs rather than HTML [3].

The free tier cannot find the page for you: Grounding with Google Search is not available on the free tier [2]. Exa, Tavily, sitemaps, or RSS must supply the URL.

### Capacity

Gemini does not publish general free-tier RPM/TPM/RPD. The rate-limit page says limits depend on the usage tier and "can be viewed in Google AI Studio"; it publishes no table for Hydrogen or the Flash models [1]. The only public free-tier table is for Gemini Decision 1, a different API: 200 RPM, 50,000 TPM, 10,000 RPD [1]. Those numbers are not Hydrogen's limits and must not be used for budgeting.

For illustration only: at 5,000 tokens per call, a 50,000 TPM ceiling would allow 10 calls/minute. If Hydrogen's actual TPM is lower, TPM binds first. The practical answer is to open the project's rate-limit page in AI Studio, record the RPM/TPM/RPD, and run a 20-call probe before the first real run. Treat capacity as unknown until measured.

### Traps

- **Free-tier training.** Google uses free-tier prompts and responses to improve its products, and "human reviewers may read, annotate, and process your API input and output" [4]. Do not send applicant data, private notes, or anything confidential through the free tier. Public scholarship pages are the intended use here.
- **Age and use.** The API terms require users to be 18 or older, describe the API as for professional or business use rather than consumer use, and require paid services for API clients made available in the EEA, Switzerland, or the UK [4]. Pakistan is not in that region list, but the consumer-use clause is broad enough to read before launch.
- **Verification.** A free-tier project may return `403 FREE_TIER_VERIFICATION_REQUIRED` until verified. Desktop computers, emulators, and virtual devices cannot complete verification; rooted Android phones and phones with unlocked bootloaders do not pass [5]. Pakistan is in the available-regions list [6].
- **Reset and scope.** RPD resets at midnight Pacific time, and limits are per project, not per API key [1]. A new key in the same project does not reset anything.
- **No search grounding.** The free tier has no Grounding with Google Search [2]. Budget a separate search provider.
- **No guarantee.** "Specified rate limits are not guaranteed and actual capacity may vary" [1]. Do not build a hard dependency on an unmeasured number.

### Verdict

Best free verifier and long-context extractor. Use it first for `verify` and `extract-long`, keep a published-budget fallback because the quota is opaque, and never send sensitive data through the free tier.

## 2. Cloudflare Workers AI — Gemma 4 26B

### What $0 buys

- Workers AI includes 10,000 Neurons per day on the Workers Free plan, reset at 00:00 UTC. Above that, Workers Paid is billed at $0.011 per 1,000 Neurons [19].
- Text generation has a default limit of 300 requests per minute, unless the model requires the Workers Paid plan [20].
- `@cf/google/gemma-4-26b-a4b-it` is not on the paid-only model list. It has a 256,000-token context window, zero data retention, function calling, reasoning, and vision. It costs $0.10 per million input tokens and $0.30 per million output tokens, or 9,091 and 27,273 Neurons per million tokens [19][21].
- The Workers Free plan also includes 100,000 Worker requests/day and 10 ms of CPU per invocation [22]. Those are Worker limits, not AI tokens; AI calls consume Neurons separately [19].

### Independent second verifier?

Yes. Cloudflare is a different serving vendor from Groq, and Gemma is a different model family from Llama. Zero data retention is a useful property for public pages. The published daily budget makes it the most predictable fallback of the six.

The model itself is Google's, so it is not a different family from Gemini. If the goal is a third lineage beyond Groq and Google, use ERNIE via OpenRouter or Qwen via Alibaba instead.

### JSON from a 20k–30k character page?

Yes, with validation. The model page exposes `response_format` for JSON output [21], but it does not advertise a strict schema-bound structured-output mode. Parse with zod and retry on failure. The 256k context covers a 30,000-character page with plenty of room for instructions and a schema.

### Capacity

Using the published Neuron rates [19][21]:

| Input tokens | Output tokens | Neurons per call | Calls per day (10,000 Neurons) |
| --- | --- | --- | --- |
| 5,000 | 500 | 59.1 | 169 |
| 4,500 | 500 | 54.5 | 183 |
| 5,000 | 1,000 | 72.7 | 137 |
| 5,000 | 2,000 | 100.0 | 100 |
| 7,500 | 500 | 81.8 | 122 |

- The pipeline's `dailyCallLimit` is 180 [30]. At 5,000 input + 500 output, Cloudflare alone covers 169 of 180 calls; it cannot also absorb many retries. At 4,500 + 500 it covers 183, just over the cap.
- A 30,000-character page at 7,500 input + 500 output drops to about 122 calls/day.
- If you pay, 59.1 Neurons/call × 180 calls = 10,636 Neurons, or about $0.12/day at $0.011 per 1,000 Neurons [19]. That is the cheapest paid fallback among the providers checked.

### Traps

- **Paid-only models.** Some frontier models require Workers Paid or prepaid AI Gateway credits; the pricing page lists them explicitly [19]. Gemma 4 26B is not on that list today, but check the model page before adding another model.
- **Small daily budget.** 10,000 Neurons is about 169 calls at 5k + 500. A longer output, a larger model, or a retry loop can exhaust it quickly.
- **UTC reset.** The daily reset is 00:00 UTC, not Pakistan time [19].
- **Worker limits are separate.** The 100,000 requests/day and 10 ms CPU limits are for Worker invocations [22]; they do not give you more AI tokens.
- **Model family.** Gemma is Google's model. For independence from both Groq and Google, use a different family.

### Verdict

Best published-budget fallback and a strong second verifier. Put it after Gemini in `verify`, and use it as the first fallback when Gemini returns 429. Do not expect it to absorb both the full 180-call cap and retries.

## 3. OpenRouter — free models

### What $0 buys

- Free model variants (IDs ending in `:free`) are limited to 20 requests per minute and 50 requests per day if you have purchased fewer than 10 credits all-time. If you have purchased at least 10 credits, the daily limit is 1,000 [9].
- The docs grant the higher daily ceiling starting one credit below the threshold to absorb rounding and top-up fees; the page renders this as `threshold − 1`, which is 9 credits when the threshold is 10 [9]. Treat $10 as the safe threshold.
- On 2026-11-28 the live catalogue had 10 text models with `:free` IDs, plus `openrouter/free` (a router that selects free models at random) and two zero-priced Lyria music models [11].
- The best JSON candidates on that date were:
  - `baidu/ernie-5.5-flash-preview:free`: 1,024,000 context, 921,600 max output, `structured_outputs` and `response_format` [11].
  - `particle-ai/particle-1:free`: 1,048,576 context, 943,718 max output, `structured_outputs` [11].
  - `nvidia/nemotron-3.5-super-vl:free`: 1,000,000 context, 131,072 max output, `structured_outputs` [11].
  - `google/gemma-4-31b-it:free` and `google/gemma-4-26b-a4b-it:free`: 262,144 context, 32,768 max output, `response_format` only, no `structured_outputs` [11].
- `openrouter/free` is a 200,000-token router that "selects free models at random" [11]. Do not use it for a verifier: the model changes between calls.

### Independent second verifier?

Conditional yes. ERNIE is a different lineage from Groq's models; Particle and Nemotron are also different. But the free variant is a preview, the upstream provider can vary, and 50 RPD is only enough for spot checks. With $10 lifetime, 1,000 RPD is enough for a nightly verifier, but that is no longer $0.

OpenRouter is a router, not a single provider. The docs note that a 429 can come from the upstream provider, and fallback routing may retry another provider for the same model [9]. If you need an audit trail, record which upstream provider served each call.

### JSON from a 20k–30k character page?

Yes for ERNIE, Particle, and Nemotron: structured outputs are supported [11]. Gemma 4 31B and 26B support `response_format` but not `structured_outputs` [11], so validate the JSON. A 20,000–30,000-character page is roughly 5,000–7,500 tokens, well inside all of these contexts.

### Capacity

- 50 RPD = 50 calls/day. At 5,500 tokens per call, that is 275,000 tokens/day.
- 1,000 RPD = 1,000 calls/day. At 5,500 tokens per call, that is 5.5 million tokens/day.
- 20 RPM = 20 calls/minute. At 5,500 tokens per call, that is 110,000 TPM.
- These are platform ceilings. Provider-side 429s can be lower, and free models share capacity [9].

### Traps

- **Training routing.** Free models may route to providers that train on prompts. OpenRouter has separate privacy settings for paid and free models; opting out of training stops routing to providers that train, which can remove some free models [10].
- **Preview and churn.** ERNIE 5.5 Flash is a preview model. Free model IDs and availability change; re-read `/api/v1/models` on the day you deploy [11].
- **Negative balance.** A negative credit balance can block even free models [9].
- **Global capacity.** Creating more accounts or API keys does not raise limits; OpenRouter governs capacity globally [9].
- **Per account, not per key.** The 50 RPD and 1,000 RPD limits are account-level [9].
- **No SLA.** Free variants are shared capacity, and a 429 can come from either OpenRouter or the upstream provider [9].

### Verdict

Good third opinion, not a primary verifier at $0. Use ERNIE free for a handful of spot checks. If you need 1,000 RPD, the $10 lifetime purchase is the cheapest upgrade, but it breaks the $0 rule.

## 4. Alibaba Cloud Model Studio — Qwen3.8 Flash

### What $0 buys

- New users get a free quota on first activation in the **Singapore** region only; other regions have no free quota [12].
- Each model has its own independent free quota, typically 1 million tokens. Snapshot versions and the latest version are separate quotas [12].
- The quota is valid for 90 days from the later of activation, model release, or model-request approval. The countdown is not paused by inactivity; unused quota is voided at expiry [12].
- Only real-time inference is covered. Batch invocation, fine-tuning, model deployment, custom models, PAI-DSW, and OSS storage are excluded [12].
- `Free Quota Only` ("worry-free mode") is **disabled by default**. If it is off, calls continue past the quota at pay-as-you-go rates and can leave the account in arrears [12].
- Since 2026-09-15, account information must be completed before activating Model Studio. One quota per account; re-registering a new account does not grant another [12].
- API keys have no expiration [14]. A key created during the trial still authenticates after the 90-day quota expires; it simply bills.
- Qwen3.8 Flash has a 1,000,000-token context, 991,808 max input, 131,072 max output, and structured outputs in Singapore [15]. Singapore uses dynamic rate limiting; tier 1 TPM is 2,500,000, and RPM is "high enough that normal use does not trigger throttling" [13][15].

### Independent second verifier?

Yes, short-term. Qwen is a different lineage from Groq and Gemini. But the quota is a one-time 1M tokens per model, not a daily allowance, so it cannot be a durable verifier. It is suitable for a one-off Qwen bake-off or a fourth opinion on a small batch.

### JSON from a 20k–30k character page?

Yes. Structured outputs are supported in Singapore [15], and the 1M context covers a 30,000-character page easily. Validate the schema; a strong model is still not a guarantee.

### Capacity

- 1,000,000 tokens ÷ 5,500 tokens/call = about 181 calls total per model. Over 90 days that is about 2 calls/day.
- At 5,000 tokens total per call, 200 calls total, or about 2.2/day.
- At 7,500 input + 500 output for a 30,000-character page, 125 calls total, or about 1.4/day.
- Overage at Singapore list price: 5,000 input × $0.15/M + 500 output × $0.47/M = about $0.001/call [15]. 180 calls is about $0.18. That is not a budget disaster, but it is not $0, and arrears can block the commodity code [12].

### Traps

- **90-day expiry.** The clock runs even if you never call the model; unused quota is voided [12].
- **Region.** Only Singapore has free quota [12].
- **Auto-billing.** Free Quota Only is off by default. Turn it on before the first call; otherwise a forgotten key can bill [12].
- **Quota removal.** Free quotas are removed without much notice: qwen3.7-flash and qwen3.7-max were removed on 2026-11-19 [12]. Do not assume a model is free because it was last month.
- **Snapshot quotas.** A dated snapshot and the undated latest version are separate models with separate quotas [12].
- **Key persistence.** API keys do not expire [14], so an old key keeps working after the free quota ends, at paid rates.

### Verdict

Useful for a one-off Qwen bake-off, not for the nightly pipeline. If you use it, enable Free Quota Only and record the expiry date in the run notes.

## 5. Mistral

### What $0 buys

- The free plan is a chat/Vibe/Studio plan: limited messages, limited web searches, limited coding sessions, basic image generation, and connectors [8].
- It does **not** include API access. "Creating API keys and using the API require billing activation and pay-as-you-go" [7].
- No free RPM/RPS or token quota is published for the API; the API is a paid product [7][8].

### Independent second verifier?

No at $0. A human could paste a page into the chat UI, but the pipeline cannot call it without billing.

### JSON from a 20k–30k character page?

Not applicable at $0. Paid Mistral models can do structured output, but that is outside the $0 constraint.

### Capacity

0 calls/day at $0.

### Traps

- **Billing activation.** API keys require billing activation and pay-as-you-go [7].
- **Free plan is not an API tier.** The free plan's limits are for Vibe and Studio, not for programmatic calls [7][8].
- **No published free API quota.** There is nothing to budget against.

### Verdict

Not usable for this project at $0. Revisit only if you decide to pay for a European provider.

## 6. Exa — search and content

### What $0 buys

- Starter gives $10 in credits on signup and resets the balance to $10 on the first of every month. No payment method is required. Unused credits do not accumulate, and only a user's first team receives the monthly grant [17].
- The first team also earns a one-time $10 onboarding bonus that does not expire [17].
- Rate limits on Starter: 10 QPS for `/search`, `/answer`, and `/chat/completions`; 5 QPS for deep search; 100 QPS for `/contents`; 20 QPS for Websets [17].
- Pricing: `/search` lite is $4 per 1,000 requests; auto/fast is $7 per 1,000; `/contents` is $1 per 1,000 pages. The base price includes 10 results; extra results are $1 per 1,000 [16].
- $10/month buys about 2,500 lite searches, 1,428 auto/fast searches, or 10,000 content pages. A mix of 1,500 lite searches ($6) and 4,000 content pages ($4) also fits [16].
- Search supports `includeDomains` with path prefixes, `excludeDomains`, `startPublishedDate`/`endPublishedDate`, `userLocation`, and `numResults` up to 100 [18].
- `lite` serves page content from Exa's cache and never fetches a page live. Use `auto` with `maxAgeHours` when freshness matters [18].

### Independent second verifier?

No. Exa is a search and content API, not a model that can adjudicate a claim. Its `outputSchema` can synthesize JSON, but that synthesis is not a source of truth; facts must come from the official page [18]. Use Exa to find the page, then Gemini, Cloudflare, or OpenRouter to read it.

### JSON from a 20k–30k character page?

Not in the same sense. `outputSchema` with `type: object` works on `auto`, `fast`, and deep search, but not on `lite` [18]. It is useful for structured discovery, such as a list of candidate URLs, not for verifying a page you already have.

### Capacity

- 2,500 lite searches/month = about 83/day.
- 10,000 content pages/month = about 333/day.
- 1,428 auto/fast searches/month = about 47/day if you need live content or synthesis.
- 10 QPS is not the binding limit at these volumes; the monthly credit is.

### Traps

- **Monthly expiry.** Credits reset, not accumulate [17].
- **First team only.** A second team gets no monthly grant [17].
- **No Snapshot on Starter.** The free plan does not include Exa Snapshot [17].
- **402 at zero.** Requests return `402 Payment Required` when credits are exhausted [17].
- **Lite is cache-only.** A page that changed today may be stale; use `auto` with `maxAgeHours` for fresh content [18].
- **Results are leads.** A search result is not evidence; the official page is the citation.

### Verdict

Best $0 search option for this project. Use lite for URL discovery, `/contents` for known official pages, and keep the official page as the citation.

## 7. Tavily — search backup

### What $0 buys

- Researcher (free) gives 1,000 API credits per month, no credit card required, at 100 RPM [23][24].
- Basic search costs 1 credit; advanced search costs 2 credits [25].
- 1,000 credits/month is about 33 basic searches/day or 16 advanced searches/day.
- Credits reset on the first day of each month [23].
- `/crawl` and `/map` are limited to 100 RPM; `/research` is limited to 20 RPM [24].

### Independent second verifier?

No. Tavily is a search and extraction API, not a model that can adjudicate a claim. It can replace Exa for discovery; it cannot verify a fact.

### JSON from a 20k–30k character page?

No. Tavily returns search results and extracted page content, not schema-bound JSON extraction from a page you supply.

### Capacity

- 1,000 basic searches/month = about 33/day.
- 500 advanced searches/month = about 16/day.
- 100 RPM is not the binding limit at this volume; the monthly credits are.

### Traps

- **Monthly reset.** Credits reset on the first of the month [23].
- **Flex tier.** On non-paying plans, search requests that set `max_age_hours` are served under a flex tier and can be refused with `434 Flex tier capacity exceeded` under load [24]. Omit `max_age_hours` to use the cache.
- **Endpoint limits.** `/research` is 20 RPM, and `/crawl`/`/map` are 100 RPM, even on higher plans [24].
- **No auto-charge on free.** When credits are exhausted, requests stop until the reset or an upgrade [23].

### Verdict

Good backup to Exa, especially if Exa's monthly credits run out. It is not a verifier and does not replace the official page.

## 8. Free search alternatives

| Provider | $0 allowance | Rate limit | Capacity | Best use | Trap |
| --- | --- | --- | --- | --- | --- |
| Exa Starter | $10 credits/month | 10 QPS search; 100 QPS contents | ~83 lite searches/day or ~333 content pages/day | Official-page discovery with domain/path filters | Credits expire monthly; lite is cache-only |
| Tavily Researcher | 1,000 credits/month | 100 RPM | ~33 basic searches/day | Backup discovery and extraction | Flex tier `434` on live content |
| Brave Search API | Unverified on 2026-11-28 | Not verified | Not verified | Possible third option | Live page unreachable; snapshot contradicts itself |
| Google Programmable Search JSON | 100 queries/day for existing customers | 100/day | 100/day | Legacy only | Closed to new customers; ends 2027-01-01 |
| Sitemaps / RSS / Wayback | Free, no key | Publisher-dependent | Unlimited within politeness | Perpetual $0 baseline | Finds URLs, not facts |

- Brave's live page returned a transport error from this environment on 2026-11-28. The 2026-11-22 snapshot says "$5 per 1,000 requests" and "$5 in free credits every month", while the hero copy says "up to $20"; the inconsistency means it cannot be budgeted as a quota [27]. Treat it as unverified until the live page is readable.
- Google's Custom Search JSON API is closed to new customers; existing customers have until 2027-01-01, and the free allowance is 100 queries/day [26]. It cannot be adopted for a new project.
- The only perpetual $0 layer is publisher-declared sitemaps/RSS plus Wayback CDX and Common Crawl's index. These find URLs; they do not supply facts. The 2026-11-27 note covers the discovery pattern and the politeness rules [28].

## 9. Recommendation

1. **Keep Groq as the primary extractor.** This note does not re-audit Groq; it looks for an independent second opinion.
2. **Use Gemini 4 Hydrogen as the first verifier and long-page extractor.** It is the only free provider with a 1M context, structured outputs, PDF input, and a different vendor from Groq. Read the project's AI Studio limits before the first run; do not assume a quota.
3. **Use Cloudflare Gemma 4 26B as the second verifier and first fallback.** It has a published 10,000-Neuron/day budget, 256k context, zero data retention, and about 169 calls/day at 5k + 500. That is almost the entire 180-call daily cap, so do not also rely on it for retries.
4. **Use OpenRouter ERNIE 5.5 Flash free for a third opinion on a small number of items.** Do not put it in the nightly path at 50 RPD. If you need 1,000 RPD, the $10 lifetime purchase is the cheapest upgrade, but it breaks the $0 rule.
5. **Do not use Alibaba in the nightly path.** Use it for a one-off Qwen bake-off if you want a fourth family; enable Free Quota Only and record the 90-day expiry.
6. **Do not add Mistral at $0.** The free plan has no API.
7. **For search, use Exa Starter first, Tavily Researcher as backup, and sitemaps/RSS as the no-key baseline.** Neither Exa nor Tavily is a verifier.

Routing suggestion, using the existing provider order and `exclude` [29][30]:

| Task | Current | Suggested | Why |
| --- | --- | --- | --- |
| `extract` | `['groq','gemini']` | `['groq','gemini']` | Unchanged; Groq is fast and cheap |
| `extract-long` | `['gemini','groq']` | `['gemini','cloudflare']` | Cloudflare's 256k context is a safer fallback than a second Groq call |
| `verify` | `['gemini','groq']` | `['gemini','cloudflare']` with `exclude: ['groq']` | The verifier must not be the extractor |
| `discover` | `['groq','gemini']` | `['groq','gemini']` | Unchanged; search stays Exa/Tavily, not an LLM |

When Gemini was the extractor, use `['cloudflare','openrouter']` with `exclude: ['gemini','groq']` for the verification call. Record the provider and model in the verification artifact so a later reviewer can see which model disagreed.

If the free quotas run out, the paid escape hatches are not equal: Cloudflare is about $0.12/day for 180 calls at 5k + 500, Gemini is about $2.03/day at list price, and Alibaba is about $0.18/day [2][15][19]. Cloudflare is the cheapest fallback, which reinforces its place as the second verifier.

## 10. What to measure before relying on this

- **Gemini:** open the project's rate-limit page in AI Studio and record RPM/TPM/RPD for Hydrogen. Run a 20-call probe and watch for 429. Do not substitute Decision 1's numbers.
- **Cloudflare:** check the model page for "requires Workers Paid" before adding a model. Record the Neuron cost per call from the pricing table, not from this note.
- **OpenRouter:** re-read `/api/v1/models` on the day you deploy; free model IDs change. Record the upstream provider for each call if you need an audit trail.
- **Alibaba:** check the console free-quota page for the model and expiry. Enable Free Quota Only and set a spending alert before the first call.
- **Exa/Tavily:** check the credit balance before the run. Exa returns 402 at zero; Tavily stops until the monthly reset.
- **All:** free tiers change without notice. This report is a snapshot, not a contract.

## Sources

All web sources accessed 2026-11-28. Local project files read 2026-11-28.

1. Google, "Gemini API rate limits" — https://ai.google.dev/gemini-api/docs/rate-limits
2. Google, "Gemini Developer API pricing" — https://ai.google.dev/gemini-api/docs/pricing
3. Google, "Gemini 4 Hydrogen" — https://ai.google.dev/gemini-api/docs/models/gemini-4-hydrogen
4. Google, "Gemini API Additional Terms of Service" (effective 2026-03-23) — https://ai.google.dev/gemini-api/docs/terms
5. Google, "Project and account verification" — https://ai.google.dev/gemini-api/docs/verification
6. Google, "Available regions for Google AI Studio and Gemini API" — https://ai.google.dev/gemini-api/docs/available-regions
7. Mistral, "Usage and limits" — https://docs.mistral.ai/deployment/laplateforme/tier/
8. Mistral, "Pricing" — https://mistral.ai/pricing
9. OpenRouter, "Limits" — https://openrouter.ai/docs/api-reference/limits
10. OpenRouter, "Provider Logging" — https://openrouter.ai/docs/guides/privacy/provider-logging
11. OpenRouter, model catalogue API — https://openrouter.ai/api/v1/models
12. Alibaba Cloud, "Free quota for new users" — https://www.alibabacloud.com/help/en/model-studio/new-free-quota
13. Alibaba Cloud, "Rate limiting" — https://www.alibabacloud.com/help/en/model-studio/rate-limit
14. Alibaba Cloud, "Obtain an API key" — https://www.alibabacloud.com/help/en/model-studio/get-api-key
15. Alibaba Cloud, "qwen3.8-flash" — https://www.alibabacloud.com/help/en/model-studio/qwen3-8-flash
16. Exa, "Pricing" — https://exa.ai/pricing
17. Exa, "Billing and Rate Limits" — https://exa.ai/docs/reference/rate-limits
18. Exa, "Exa Search API" — https://exa.ai/docs/search/quickstart
19. Cloudflare, "Workers AI Pricing" — https://developers.cloudflare.com/workers-ai/platform/pricing/
20. Cloudflare, "Workers AI Limits" — https://developers.cloudflare.com/workers-ai/platform/limits/
21. Cloudflare, "gemma-4-26b-a4b-it" — https://developers.cloudflare.com/workers-ai/models/gemma-4-26b-a4b-it/
22. Cloudflare, "Workers Pricing" — https://developers.cloudflare.com/workers/platform/pricing/
23. Tavily, "Pricing" — https://www.tavily.com/pricing
24. Tavily, "Rate Limits" — https://docs.tavily.com/documentation/rate-limits
25. Tavily, "Credits & Pricing" — https://docs.tavily.com/documentation/api-credits
26. Google, "Custom Search JSON API overview" — https://developers.google.com/custom-search/v1/overview
27. Brave Search API pricing, Wayback snapshot 2026-11-22 — http://web.archive.org/web/20261122123259/https://brave.com/search/api/
28. Project research note, "Agentic scholarship discovery" (2026-11-27) — docs/research/2026-11-27-agentic-scholarship-discovery.md
29. Project plan, "Data pipeline harness" (2026-11-27) — docs/superpowers/plans/2026-11-27-data-pipeline-harness.md
30. Project config — scripts/pipeline/config.ts
