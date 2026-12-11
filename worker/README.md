# Scholarship cron Worker

Two Cloudflare cron triggers replace GitHub's best-effort scheduler:

| Cron (UTC) | Pakistan time | Action |
| --- | --- | --- |
| `17 22 * * *` | 03:17 | Dispatch `.github/workflows/pipeline.yml` on `main` |
| `0 2 * * *` | 07:00 | Dispatch `.github/workflows/pages.yml` on `main` |

The pipeline commits data with a `[CF-Pages-Skip] ` prefix, so data commits do
not publish the site. The 07:00 dispatch is the once-a-day publish, after the
data window has closed; `pages.yml` also has a GitHub schedule at the same time
as a backup. The workflow guard turns any later GitHub scheduled slot into a
no-op once a run has succeeded.

## Deploy

```bash
cd worker
npx wrangler login
npx wrangler secret put GITHUB_TOKEN   # fine-grained, Actions: write on this repo
npx wrangler secret put GITHUB_REPO    # owner/repo
npx wrangler deploy
npx wrangler deployments list
```

The old `DEPLOY_HOOK_URL` secret is no longer read; delete it with
`npx wrangler secret delete DEPLOY_HOOK_URL`.

## Verify

After 03:17 PKT, check the Worker's cron log and the Actions run list. After
07:00 PKT, check that the `Publish site` workflow ran and that
`https://scholarships-pk.jawadabdul786110.workers.dev` serves the day's data
(the `scholarships.jawadabdul786110.workers.dev` front door 301s there).
