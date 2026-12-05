// Cloudflare Worker cron. Two precise slots replace GitHub's unreliable
// scheduler: dispatch the data pipeline early, publish the site once the data
// window has closed.
export interface Env {
  GITHUB_TOKEN: string
  GITHUB_REPO: string
}

export const DATA_CRON = '17 22 * * *'
export const PUBLISH_CRON = '0 2 * * *'

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>

async function dispatchWorkflow(env: Env, workflow: string, fetchImpl: FetchLike): Promise<void> {
  const response = await fetchImpl(
    `https://api.github.com/repos/${env.GITHUB_REPO}/actions/workflows/${workflow}/dispatches`,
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
}

export async function runCron(cron: string, env: Env, fetchImpl: FetchLike = fetch): Promise<void> {
  if (cron === DATA_CRON) return dispatchWorkflow(env, 'pipeline.yml', fetchImpl)
  if (cron === PUBLISH_CRON) return dispatchWorkflow(env, 'pages.yml', fetchImpl)
  throw new Error(`unexpected cron: ${cron}`)
}

export default {
  async scheduled(event: { cron: string }, env: Env): Promise<void> {
    await runCron(event.cron, env)
  },
}
