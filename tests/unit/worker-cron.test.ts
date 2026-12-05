import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { DATA_CRON, PUBLISH_CRON, runCron } from '../../worker/src/index'

const env = {
  GITHUB_TOKEN: 'token',
  GITHUB_REPO: 'owner/repo',
}

function recorder(ok = true) {
  const calls: Array<{ url: string; init?: RequestInit }> = []
  return {
    calls,
    fetchImpl: async (url: string, init?: RequestInit) => {
      calls.push({ url, init })
      return new Response(null, { status: ok ? 204 : 500 })
    },
  }
}

describe('runCron', () => {
  test('dispatches the pipeline workflow at the data slot', async () => {
    const { calls, fetchImpl } = recorder()
    await runCron(DATA_CRON, env, fetchImpl)
    expect(calls).toHaveLength(1)
    expect(calls[0]!.url).toBe(
      'https://api.github.com/repos/owner/repo/actions/workflows/pipeline.yml/dispatches',
    )
    expect(calls[0]!.init?.method).toBe('POST')
    expect((calls[0]!.init?.headers as Record<string, string>).authorization).toBe('Bearer token')
    expect(JSON.parse(String(calls[0]!.init?.body))).toEqual({ ref: 'main' })
  })

  test('dispatches the publish workflow at the publish slot', async () => {
    const { calls, fetchImpl } = recorder()
    await runCron(PUBLISH_CRON, env, fetchImpl)
    expect(calls).toHaveLength(1)
    expect(calls[0]!.url).toBe(
      'https://api.github.com/repos/owner/repo/actions/workflows/pages.yml/dispatches',
    )
    expect(calls[0]!.init?.method).toBe('POST')
    expect(JSON.parse(String(calls[0]!.init?.body))).toEqual({ ref: 'main' })
  })

  test('throws when the dispatch is rejected', async () => {
    const { fetchImpl } = recorder(false)
    await expect(runCron(DATA_CRON, env, fetchImpl)).rejects.toThrow('dispatch failed: 500')
  })

  test('refuses an unknown cron', async () => {
    const { fetchImpl } = recorder()
    await expect(runCron('0 0 * * *', env, fetchImpl)).rejects.toThrow('unexpected cron')
  })

  test('wrangler.toml schedules both slots', () => {
    const config = readFileSync(new URL('../../worker/wrangler.toml', import.meta.url), 'utf8')
    expect(config).toContain(`"${DATA_CRON}"`)
    expect(config).toContain(`"${PUBLISH_CRON}"`)
  })
})
