// Cloudflare Worker cron. Two precise slots replace GitHub's unreliable
// scheduler: dispatch the data pipeline early, publish the site late.
export interface Env {
  GITHUB_TOKEN: string
  GITHUB_REPO: string
  DEPLOY_HOOK_URL: string
}

export const DATA_CRON = '17 22 * * *'
export const PUBLISH_CRON = '30 18 * * *'

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>

export async function runCron(cron: string, env: Env, fetchImpl: FetchLike = fetch): Promise<void> {
  if (cron === DATA_CRON) {
    const response = await fetchImpl(
      `https://api.github.com/repos/${env.GITHUB_REPO}/actions/workflows/pipeline.yml/dispatches`,
      {
        method: 'POST',
        headers: {
          authorization: `Bearer ${env.GITHUB_TOKEN}`,
          accept: 'application/vnd.github+json',
          'content-type': 'application/json',
          'user-agent': 'scholarship-tracker-cron',
          'x-github-api-version': '2022-11-28',
        },
        body: JSON.stringify({ ref: 'main' }),
      },
    )
    if (!response.ok) throw new Error(`workflow dispatch failed: ${response.status}`)
    return
  }

  if (cron === PUBLISH_CRON) {
    const response = await fetchImpl(env.DEPLOY_HOOK_URL, { method: 'POST' })
    if (!response.ok) throw new Error(`deploy hook failed: ${response.status}`)
    return
  }

  throw new Error(`unexpected cron: ${cron}`)
}

export default {
  async scheduled(event: { cron: string }, env: Env): Promise<void> {
    await runCron(event.cron, env)
  },
}
