# Scholarship cron Worker

Two Cloudflare cron triggers replace GitHub's best-effort scheduler:

| Cron (UTC) | Pakistan time | Action |
| --- | --- | --- |
| `17 22 * * *` | 03:17 | Dispatch `.github/workflows/pipeline.yml` on `main` |
| `0 2 * * *` | 07:00 | Dispatch `.github/workflows/pages.yml` on `main` (daily health check) |

Cloudflare Pages publishes the site itself on every push to `main`, so the 07:00
dispatch checks the canonical origin rather than deploying it. `pages.yml` also
has a GitHub schedule at the same time as a backup; GitHub's scheduler is
best-effort, which is why the Worker is the primary clock.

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
`https://scholarships-pk.pages.dev` serves the day's data; Cloudflare Pages
builds it on every push, so the 07:00 dispatch only runs the health check in
`.github/workflows/pages.yml`.
