import { expect, test, vi } from 'vitest'
import { loadConfig } from '../../scripts/pipeline/config'
import { ProvidersExhaustedError, createRouter } from '../../scripts/pipeline/router'
import { RateLimitScheduler } from '../../scripts/pipeline/scheduler'
import { createMemoryStore, emptyState, recordProviderCall, setKeyCooldown, setProviderCooldown } from '../../scripts/pipeline/state'
import type { FetchLike } from '../../scripts/pipeline/http'
import type { AiRequest, PipelineState } from '../../scripts/pipeline/types'

const NOW = new Date('2026-11-27T06:00:00.000Z') // 11:00 in Pakistan
const DAY = '2026-11-27'

const REQUEST: AiRequest = {
  task: 'extract',
  system: 'SYS',
  user: 'USER',
  temperature: 0,
  maxOutputTokens: 512,
}

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  })
}

function groqAnswer(text: string): Response {
  return jsonResponse({
    choices: [{ message: { content: text } }],
    usage: { prompt_tokens: 12, completion_tokens: 3 },
  })
}

function geminiAnswer(text: string): Response {
  return jsonResponse({
    candidates: [{ content: { parts: [{ text }] } }],
    usageMetadata: { promptTokenCount: 12, candidatesTokenCount: 3 },
  })
}

interface FixtureOptions {
  state?: PipelineState
  groq?: () => Response
}

function fixture(options: FixtureOptions = {}) {
  const config = loadConfig({ GEMINI_API_KEY: 'g', GROQ_API_KEY: 'q' }, '/srv/app')
  const base = createMemoryStore(options.state ?? emptyState())
  const persist = vi.fn((next: PipelineState) => base.set(next))
  const store = { kind: base.kind, get: base.get, set: persist }
  const fetchImpl = vi.fn<FetchLike>(async (url) =>
    url.includes('groq.com')
      ? (options.groq ?? (() => groqAnswer('from groq')))()
      : geminiAnswer('from gemini'),
  )
  let now = NOW
  const scheduler = new RateLimitScheduler({ config, store, now: () => now })
  const router = createRouter({ config, store, scheduler, fetchImpl })
  return {
    router,
    persist,
    getState: () => store.get(),
    fetchImpl,
    advance: (ms: number) => {
      now = new Date(now.getTime() + ms)
    },
  }
}

test('the first configured provider in the task order is used', async () => {
  const { router } = fixture()

  const response = await router.complete(REQUEST)

  expect(response.providerId).toBe('groq')
  expect(response.text).toBe('from groq')
  expect(response.model).toBe('openai/gpt-oss-120b')
  expect(response.keyLabel).toBe('groq:1')
})

test('a successful call records usage and the day count', async () => {
  const { router, getState } = fixture()

  const response = await router.complete(REQUEST)

  expect(response.usage?.inputTokens).toBeGreaterThan(0)
  expect(getState().providers.groq?.callsByDay[DAY]).toBe(1)
  expect(getState().providers.groq?.tokensByDay?.[DAY]).toBe(
    response.usage!.inputTokens + response.usage!.outputTokens,
  )
})

test('a 429 cools that provider down and the next provider answers', async () => {
  const { router, getState } = fixture({
    groq: () =>
      jsonResponse({ error: { message: 'rate limit exceeded' } }, 429, { 'retry-after': '60' }),
  })

  const response = await router.complete(REQUEST)

  expect(response.providerId).toBe('gemini')
  // The cooled key's cooldown is tracked per key; the provider falls through.
  expect(getState().providers.groq?.keys?.['groq:1']?.cooldownUntil).toBe(
    '2026-11-27T06:01:00.000Z',
  )
  expect(router.available('extract')).toEqual(['gemini'])
})

test('exclude skips the primary provider for the second-model check', async () => {
  const { router, fetchImpl } = fixture()

  const response = await router.complete(REQUEST, { exclude: ['groq'] })

  expect(response.providerId).toBe('gemini')
  expect(fetchImpl).toHaveBeenCalledTimes(1)
  expect(String(fetchImpl.mock.calls[0]![0])).toContain('generativelanguage.googleapis.com')
})

test('a provider over the daily cap is skipped', async () => {
  const config = loadConfig({ GEMINI_API_KEY: 'g', GROQ_API_KEY: 'q' }, '/srv/app')
  let state = emptyState()
  for (let call = 0; call < 180; call += 1) state = recordProviderCall(state, 'groq', DAY)
  const base = createMemoryStore(state)
  const scheduler = new RateLimitScheduler({ config, store: base, now: () => NOW })
  const router = createRouter({ config, store: base, scheduler, fetchImpl: vi.fn<FetchLike>() })

  expect(router.available('extract')).toEqual([])
  await expect(router.complete(REQUEST)).rejects.toBeInstanceOf(ProvidersExhaustedError)
})

test('all providers cooling down throws ProvidersExhaustedError', async () => {
  const config = loadConfig({ GEMINI_API_KEY: 'g', GROQ_API_KEY: 'q' }, '/srv/app')
  let state = emptyState()
  state = setProviderCooldown(state, 'groq', '2026-11-27T07:00:00.000Z')
  state = setProviderCooldown(state, 'gemini', '2026-11-27T07:00:00.000Z')
  const base = createMemoryStore(state)
  const scheduler = new RateLimitScheduler({ config, store: base, now: () => NOW })
  const router = createRouter({ config, store: base, scheduler, fetchImpl: vi.fn<FetchLike>() })

  await expect(router.complete(REQUEST)).rejects.toBeInstanceOf(ProvidersExhaustedError)
})

test('available lists only configured, ready providers', () => {
  const config = loadConfig({ GROQ_API_KEY: 'q' }, '/srv/app')
  const store = createMemoryStore(emptyState())
  const scheduler = new RateLimitScheduler({ config, store, now: () => NOW })
  const router = createRouter({
    config,
    store,
    scheduler,
    fetchImpl: vi.fn<FetchLike>(),
  })

  expect(router.available('extract')).toEqual(['groq'])
  // Groq is the extractor. It must never verify its own work.
  expect(router.available('verify')).toEqual([])
  expect(router.available('extract', ['groq'])).toEqual([])
})

test('a provider request error falls through without a cooldown', async () => {
  const { router, getState } = fixture({
    groq: () => jsonResponse({ error: { message: 'server exploded' } }, 500),
  })

  const response = await router.complete(REQUEST)

  expect(response.providerId).toBe('gemini')
  expect(getState().providers.groq?.cooldownUntil ?? null).toBeNull()
})

test('multi-key failover: when one key hits 429, the next key takes over', async () => {
  const config = loadConfig(
    {
      GROQ_API_KEY_1: 'key-1',
      GROQ_API_KEY_2: 'key-2',
    },
    '/srv/app',
  )
  const store = createMemoryStore(emptyState())
  const fetchImpl = vi.fn<FetchLike>(async (_url, init) => {
    const auth = (init?.headers as Record<string, string>)?.authorization ?? ''
    if (auth.includes('key-1')) {
      return jsonResponse({ error: { message: 'rate limit 429' } }, 429, { 'retry-after': '60' })
    }
    return groqAnswer('answer from key 2')
  })

  const scheduler = new RateLimitScheduler({ config, store, now: () => NOW })
  const router = createRouter({ config, store, scheduler, fetchImpl })

  const response = await router.complete(REQUEST)

  expect(response.keyLabel).toBe('groq:2')
  expect(response.text).toBe('answer from key 2')
  expect(store.get().providers.groq?.keys?.['groq:1']?.cooldownUntil).toBe('2026-11-27T06:01:00.000Z')
  expect(store.get().providers.groq?.keys?.['groq:2']?.callsByDay[DAY]).toBe(1)
})
test('a request too large for the first provider is tried on the next', async () => {
  const config = loadConfig({ GEMINI_API_KEY: 'g', GROQ_API_KEY: 'q' }, '/srv/app')
  config.limits = {
    groq: {
      providerId: 'groq',
      model: 'openai/gpt-oss-120b',
      limits: { rpm: 30, rpd: 1000, tpm: 100, tpd: 100_000 },
      scope: 'project',
    },
    gemini: {
      providerId: 'gemini',
      model: 'gemini-test',
      limits: { rpm: 30, rpd: 1000, tpm: 1_000_000, tpd: 10_000_000 },
      scope: 'project',
    },
  }
  const base = createMemoryStore(emptyState())
  const store = { kind: base.kind, get: base.get, set: base.set }
  const fetchImpl = vi.fn<FetchLike>(async (url) =>
    url.includes('groq.com') ? groqAnswer('from groq') : geminiAnswer('from gemini'),
  )
  const scheduler = new RateLimitScheduler({ config, store, now: () => NOW })
  const router = createRouter({ config, store, scheduler, fetchImpl })

  const response = await router.complete({ ...REQUEST, user: 'x'.repeat(4000) })

  expect(response.providerId).toBe('gemini')
  expect(response.text).toBe('from gemini')
  expect(fetchImpl).toHaveBeenCalledTimes(1)
})
