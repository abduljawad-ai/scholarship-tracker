# API rotation — primary-source verification

Date accessed: **2026-12-01**. Sources: vendor docs, terms, pricing pages only.
Quotation marks are the page's words, not paraphrase. **UNVERIFIED** = page is silent or ambiguous.

---
## 1. Gemini API rate limits

URL: https://ai.google.dev/gemini-api/docs/rate-limits — "Rate limits" — accessed 2026-12-01

- "Rate limits are applied per project, not per API key."
- "Requests per day (**RPD**) quotas reset at midnight Pacific time."
- "Rate limits depend on a variety of factors (such as your usage tier) and can be viewed in Google AI Studio."
- "Limits vary depending on the specific model being used, and some limits only apply to specific models."
- "Rate limits are more restricted for experimental and preview models."
- "Specified rate limits are not guaranteed and actual capacity may vary."
- "We offer no guarantees about increasing your rate limit, but we'll do our best to review your request."

**Free-tier table:** there is **no general free-tier RPM/RPD table** on this page as served. Only model-specific tables appear (Gemini Omni Flash and Genie 4 Free = "Not supported"; Gemini Decision 1 Free = 200 RPM / 50,000 TPM / 10,000 RPD; plus Batch and priority notes). General limits are deferred to AI Studio.

**For the pipeline:** a second key inside the same project adds no quota — limits are per project. Rotation replaces a dead key; it does not multiply throughput.

---
## 2. Gemini API keys

URL: https://ai.google.dev/gemini-api/docs/api-key — "Using Gemini API keys" — accessed 2026-12-01

- "Every Gemini API key is associated with a Google Cloud project."
- "Standard API keys: Associate requests with a Google Cloud project for billing and quota purposes."
- "If you are a new user, Google AI Studio automatically creates a default Google Cloud project and API key after you accept the Terms of Service."
- "Starting May 28, 2026, all new API keys created in Google AI Studio are automatically created as auth keys."
- "The Gemini API rejects requests from **unrestricted standard keys**. Standard API keys that have explicit restrictions applied continue to work."
- "Treat your Gemini API key like a password. If compromised, others can consume your project's quota, incur unexpected billing charges, and access private resources."
- "**Keep keys confidential**: Never check API keys into source control systems like Git."
- "**Generate a new key**: Create a replacement key in Google AI Studio or the Cloud console."
- "**Disable or delete the compromised key**: Disable the leaked key in the Cloud console once the new key is verified. Do not delete the old key until the new key is fully active to avoid application downtime."

**For the pipeline:** the documented order is create → deploy → verify → disable old, a staged swap rather than delete-then-create.

**Not stated:** one sentence saying multiple keys in a project share quota. §1 (per project) plus §4 ("all keys within a project") is the closest. **UNVERIFIED** as a verbatim sentence.

---
## 3. Gemini terms + Prohibited Use Policy

### 3a. Additional Terms
URL: https://ai.google.dev/gemini-api/terms — "Gemini API Additional Terms of Service"
Page states "Effective March 23, 2026"; accessed 2026-12-01

- "You may not attempt to bypass these protective measures or use content that violates the API Terms or these Additional Terms."
- "You must be 18 years of age or older to use the APIs."

**Silent on** multiple accounts, multiple projects, rate limits and quota circumvention: no sentence on the page uses those terms. **Not stated on this page.**

### 3b. Prohibited Use Policy
URL: https://policies.google.com/terms/generative-ai/use-policy — "Generative AI Prohibited Use Policy"
Page states "Last Modified: December 17, 2024"; accessed 2026-12-01

- "Abuse of, harm to, interference with, or disruption to Google's or others' infrastructure or services."
- "Circumvention of abuse protections or safety filters -- for example, manipulating the model to contravene our policies."

**What the terms actually say:** neither page names "creating extra accounts/projects to bypass quotas". The nearest clauses above are framed around content and model safety filters. Whether account farming falls under them is **UNVERIFIED**; the pages do not say.

---
## 4. Gemini billing / free tier is per project

URL: https://ai.google.dev/gemini-api/docs/billing — "Billing" — accessed 2026-12-01

- "**Free** | [Active project](/docs/api-key#google-cloud-projects) or free trial; some projects need [verification](/docs/verification)"
- "New accounts begin on the Free Tier, which allows access to [certain models](/docs/pricing) in the Gemini API and AI Studio, up to the models' free tier [rate limits](https://aistudio.google.com/rate-limit)."
- "API keys are credentials generated inside a project. They have no independent billing settings; they inherit the tier limits and billing status of the project."
- "The cumulative usage from all keys within a project counts toward that project's spend cap and the billing account's total spend."

Cross-check, troubleshooting §13: "**Creating a new API key in the same project won't resolve the error.** Google evaluates eligibility at the Google Cloud project level."

**For the pipeline:** free tier attaches to the Google Cloud project. New project = new allocation; new key in the same project = none.

`cloud.google.com/free/docs/free-cloud-features` was not needed; the Gemini pages answer this directly. Not quoted.

---
## 5. Groq rate limits

URL: https://console.groq.com/docs/rate-limits — "Rate Limits" — accessed 2026-12-01

- "Rate limits apply at the organization level, not individual users. You can hit any limit type depending on which threshold you reach first."
- Free-plan table as served (the **Free Plan Limits** tab is active; `openai/gpt-oss-120b` row):

| MODEL ID | RPM | RPD | TPM | TPD |
| --- | --- | --- | --- | --- |
| openai/gpt-oss-120b | 30 | 1K | 8K | 200K |

- "Note that the limits shown below are the base limits for the Developer plan, and higher limits are available for select workloads and enterprise use cases."

**UNVERIFIED:** that sentence conflicts with the active Free tab. The numbers are what the table shows; the plan attribution is ambiguous on the page as served.

**429 / Retry-After**

- "When you exceed rate limits, our API returns a `429 Too Many Requests` HTTP status code."
- "**Note**: `retry-after` is only set if you hit the rate limit and status code 429 is returned. The other headers are always included."
- Header table: "| retry-after | 2 | In seconds |"

**For the pipeline:** read `retry-after` only on 429; it is documented as absent otherwise. Org-wide limits mean parallel jobs share the budget.

### 5a. Groq acceptable use (controls the pool design)

URL: https://console.groq.com/docs/legal/ai-policy — "Groq Acceptable Use & Responsible AI Policy" — Effective October 15, 2025; accessed 2026-12-01

- "This Acceptable Use & Responsible AI Policy applies to a Customer’s use of Groq’s Cloud Services and AI Model Services and describes Groq’s policies and guidelines for the responsible use of these services."
- "Customer agrees not to, and not to facilitate or allow any third parties to, use the Cloud Services and AI Model Services: beyond published parameters, rate limits, or use limitations, including by registering multiple accounts or orchestrating usage between multiple organizations; for any illegal, offensive, invasive, discriminatory, dangerous, harmful, infringing, defamatory, or fraudulent purpose; ..."

**Decision for this project:** one legitimate Groq organization. Multiple keys inside that organization are for revocation resilience only; they share the organization's limits and add no throughput. Do not create accounts or organizations to multiply quota, and do not orchestrate usage across organizations. For more throughput, use the Groq Developer plan or an independent vendor (Cloudflare Workers AI, OpenRouter). Groq must never verify its own extraction.

---
## 6. GitHub Actions secrets

URL: https://docs.github.com/en/actions/security-for-github-actions/security-guides/using-secrets-in-github-actions — "Using secrets in GitHub Actions" — accessed 2026-12-01

- "To create secrets or variables on GitHub for an organization repository, you must have `write` access. For a personal account repository, you must be a repository collaborator."
- "To create secrets or variables for an environment in an organization repository, you must have `admin` access."
- "Organization owners can create secrets or variables at the organization level."
- "Organization and repository secrets are read when a workflow run is queued, and environment secrets are read when a job referencing the environment starts."
- (Secrets reference) "You can store up to 1,000 organization secrets, 100 repository secrets, and 100 environment secrets."
- (Secrets reference) "Secrets are limited to 48 KB in size."
- (Secrets reference) "If a secret with the same name exists at multiple levels, the secret at the lowest level takes precedence."

**Editing replaces the value** — REST docs, "Create or update a repository secret", `PUT /repos/{owner}/{repo}/actions/secrets/{secret_name}`:

- "Creates or updates a repository secret with an encrypted value."
- "**201** - Response when creating a secret" / "**204** - Response when updating a secret"

**For the pipeline:** `gh secret set` on an existing name is an update; the old value is not retained.

### `gh secret set`
URL: https://cli.github.com/manual/gh_secret_set — "gh secret set" — accessed 2026-12-01

- "gh secret set <secret-name> [flags]"
- "Secret values are locally encrypted before being sent to GitHub."
- "**`-b`, `--body <string>`** : The value for the secret (reads from standard input if not specified)"
- "**`-f`, `--env-file <file>`** : Load secret names and values from a dotenv-formatted file"
- "**`-e`, `--env <environment>`** : Set deployment environment secret"
- "**`-o`, `--org <organization>`** : Set organization secret"
- "**`-R`, `--repo <[HOST/]OWNER/REPO>`** : Select another repository"

```bash
$ gh secret set MYSECRET --body "$ENV_VALUE"
$ gh secret set MYSECRET --org myOrg --visibility all
$ gh secret set -f .env
$ gh secret set -f - < myfile.txt
```

**For the pipeline:** `gh secret set NAME --body "$VALUE"` is the non-interactive repo form; `--env` targets an environment; `-f` bulk-loads dotenv.

---
## 7. Manually running a GitHub Actions workflow

URL: https://docs.github.com/en/actions/managing-workflow-runs/manually-running-a-workflow — "Manually running a workflow" — accessed 2026-12-01

- "To run a workflow manually, the workflow must be configured to run on the `workflow_dispatch` event."
- "To trigger the `workflow_dispatch` event, your workflow must be in the default branch."
- "Write access to the repository is required to perform these steps."
- "To run a workflow, use the `workflow run` subcommand. Replace the `workflow` parameter with either the name, ID, or file name of the workflow you want to run."
- "If your workflow accepts inputs, GitHub CLI will prompt you to enter them. Alternatively, you can use `-f` or `-F` to add an input in `key=value` format. Use `-F` to read from a file."
- "gh workflow run greet.yml -f name=mona -f greeting=hello -F data=@myfile.txt"
- "gh workflow run WORKFLOW --ref BRANCH"
- "You can define up to 25  `inputs` for a `workflow_dispatch` event."

**For the pipeline:** `workflow_dispatch` must be committed to the default branch before the Run workflow button or `gh workflow run` will see it.

---
## 8. Cloudflare Workers AI

URL: https://developers.cloudflare.com/workers-ai/platform/pricing/ — "Pricing" — accessed 2026-12-01

- "Our free allocation allows anyone to use a total of **10,000 Neurons per day at no charge**."
- "On Workers Paid, you will be charged at $0.011 / 1,000 Neurons for any usage above the free allocation of 10,000 Neurons per day."
- "All limits reset daily at 00:00 UTC. If you exceed any one of the above limits, further operations will fail with an error."
- Table: "Workers Free | 10,000 Neurons per day | N/A - Upgrade to Workers Paid"; "Workers Paid | 10,000 Neurons per day | $0.011 / 1,000 Neurons"

URL: https://developers.cloudflare.com/workers-ai/platform/limits/ — "Limits" — accessed 2026-12-01

- "Text Generation — 300 requests per minute, unless the model requires the Workers Paid plan"
- "These limits apply per account, per model to any model that requires the Workers Paid plan … Standard Workers AI billing: 20 requests per minute; Prepaid AI Gateway credits: 50 requests per minute"

**For the pipeline:** the reset is UTC, not Pacific, and the daily cap is a Neuron budget, so cost per call is model-dependent.

---
## 9. Exa

URL: https://exa.ai/pricing — "Pricing"; docs: https://docs.exa.ai/reference/rate-limits — "Billing and Rate Limits" — accessed 2026-12-01

- "The Starter plan gives you $10 in credits (up to 2,500 Lite searches) the day you sign up, and your free balance resets to $10 on the first of every month."
- "**Starter (free)** | $10 in credits every month, plus a one-time $10 onboarding bonus … | 10 QPS"
- "Rate limits are measured in queries per second (QPS) and apply to your team as a whole, across all of its API keys."
- "When you exceed a limit, requests return `429 Too Many Requests`. Wait for the `Retry-After` header when present, or retry with exponential backoff."
- "`/search` (`lite`) | $4 / 1k requests | $1 / 1k results"; "`/contents` | $1 / 1k pages, per content type"
- "A page is one URL that Exa returns content for. A content type is one view of that page: `text`, `highlights`, or `summary`. `/contents` bills each content type separately, so one page with `text` and `highlights` counts as two."

**For the pipeline:** search and page-text fetch are separately billed; asking for `text` and `highlights` doubles the content charge.

---
## 10. Brave Search API

URL: https://api-dashboard.search.brave.com/app/documentation/pricing — "Pricing" — accessed 2026-12-01

- "$5.00 per 1,000 requests"
- "Includes free $5 in credits every month. Credits are automatically applied to your account."
- "Capacity: 50 requests per second"

**UNVERIFIED:** the card is not labelled "Free", no free query count is stated, and it is not stated whether the 50 req/s capacity applies to the free credits. $5 at $5/1,000 implies 1,000 requests, but **the page does not state that number** — do not publish it as vendor-stated.

URL: https://api-dashboard.search.brave.com/app/documentation/guides/rate-limiting — "Rate Limiting" — accessed 2026-12-01

- "Rate limits are enforced using a 1-second sliding window to count requests per plan."
- "When you exceed your rate limit, the API will return a 429 status code and your request will fail."
- Header example, not this plan's quota: "X-RateLimit-Limit — 1, 15000 (1 request/second, 15000 requests/month)".

**For the pipeline:** per-second and monthly windows are separate; read both from `X-RateLimit-*` headers.

---
## 11. Tavily

URL: https://docs.tavily.com/documentation/api-credits — "Credits & Pricing" — accessed 2026-12-01

- "You get 1,000 free API Credits every month. **No credit card required.**"
- "**Basic Search (`basic`):** Each request costs **1 API credit**."
- "**Advanced Search (`advanced`):** Each request costs **2 API credits**."
- "**Basic Extract (`basic`):** Every 5 successful URL extractions cost **1 API credit**" / "You never get charged if a URL extraction fails."

URL: https://www.tavily.com/pricing — "Find a plan to power your AI Agents" — accessed 2026-12-01

- "Researcher — Free / month … 1,000 API credits / month"
- "Your API credits reset on the first day of each month, regardless of the billing date."
- "If you exhaust your monthly credits, requests will stop until your credits reset or you upgrade to a paid plan."

**For the pipeline:** one advanced search costs two basic searches; extract is billed per five successful URLs. Price the search depth, not just the call count.

---
## 12. Node.js `--env-file`

URL: https://nodejs.org/docs/latest-v24.x/api/cli.html#--env-filefile — "Command-line API" (v24.x LTS) — accessed 2026-12-01

- "Loads environment variables from a file relative to the current directory, making them available to applications on `process.env`. … If the same variable is defined in the environment and in the file, the value from the environment takes precedence."
- "You can pass multiple `--env-file` arguments. Subsequent files override pre-existing variables defined in previous files."
- "An error is thrown if the file does not exist."
- "node --env-file=.env --env-file=.development.env index.js"
- "The format of the file should be one line per key-value pair of environment variable name and value separated by `=`"
- "v24.10.0 — The `--env-file` flag is no longer experimental."

**For the pipeline:** a manual run can layer a non-secret `.env` with a local secret file via two `--env-file` flags, later file winning. On Node 24 ≥ 24.10 this is stable.

---
## 13. Gemini 429 / error codes

URL: https://ai.google.dev/gemini-api/docs/troubleshooting — "Troubleshooting guide" — accessed 2026-12-01

- "If you receive an error indicating that you should retry your request (such as a `429 RESOURCE_EXHAUSTED` or `503 UNAVAILABLE`), we recommend implementing an exponential backoff strategy."
- "The official client SDKs … include automatic retry logic with exponential backoff by default … the Python SDK automatically retries transient errors up to four times with an initial delay of approximately 1 second and a maximum delay of 60 seconds."
- "**Add jitter:** Add random \"jitter\" to the delay to help prevent all clients from retrying at the exact same time."
- "**Retry on specific errors:** Only retry on transient errors (like `429`, `408`, or `5xx`). Do not retry on client errors (like `400`, `402`, or `403`)"

URL: https://ai.google.dev/gemini-api/docs/api-errors — "API errors" — accessed 2026-12-01

- "`rate_limit_exceeded` | 429 Too Many Requests | You have exceeded the per-minute or per-second request or token limit. | Wait and retry with exponential backoff."
- "`quota_exceeded` | 429 Too Many Requests | You have exceeded your daily quota. | Wait until the quota resets or request a quota increase."

**UNVERIFIED:** neither page documents a `Retry-After` header or a `RetryInfo` field for Gemini 429s. The docs recommend backoff with jitter and state no server-supplied delay. Do not code `Retry-After` for Gemini on the strength of these pages.
