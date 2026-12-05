# Scholarship cron Worker

Two Cloudflare cron triggers replace GitHub's best-effort scheduler:

| Cron (UTC) | Pakistan time | Action |
| --- | --- | --- |
| `17 22 * * *` | 03:17 | Dispatch `.github/workflows/pipeline.yml` on `main` |
| `30 18 * * *` | 23:30 | Call the `scholarships-pk` Deploy Hook once |

The pipeline commits data with a `[CF-Pages-Skip] ` prefix, so data commits do
not build the site. The 23:30 hook is the once-a-day publish. The workflow guard
turns any later GitHub scheduled slot into a no-op once a run has succeeded.

## Deploy

```bash
cd worker
npx wrangler login
npx wrangler secret put GITHUB_TOKEN   # fine-grained, Actions: write on this repo
npx wrangler secret put GITHUB_REPO    # owner/repo
npx wrangler secret put DEPLOY_HOOK_URL
npx wrangler deploy
npx wrangler deployments list
```

Create the Deploy Hook in Cloudflare Pages for the `scholarships-pk` project
(Settings → Builds & deployments → Deploy hooks, branch `main`), then set its
URL as `DEPLOY_HOOK_URL`. The hook URL is unauthenticated: treat it as a secret.

Pause the duplicate `scholarship-tracker` Pages project so only
`scholarships-pk` builds.

## Verify

After 03:17 PKT, check the Worker's cron log and the Actions run list. After
23:30 PKT, check that `scholarships-pk` deployed the day's data.
