import { describe, expect, test, vi } from 'vitest'
import { createCloudflareProvider } from '../../scripts/pipeline/providers/cloudflare'
import { createGeminiProvider } from '../../scripts/pipeline/providers/gemini'
import { createGroqProvider } from '../../scripts/pipeline/providers/groq'
import { createOpenRouterProvider } from '../../scripts/pipeline/providers/openrouter'
import { emptyState, recordProviderTokens } from '../../scripts/pipeline/state'
import type { AiRequest } from '../../scripts/pipeline/types'
import type { FetchLike } from '../../scripts/pipeline/http'

const REQUEST: AiRequest = {
  task: 'extract',
  system: 'system prompt',
  user: 'user prompt',
  temperature: 0,
  maxOutputTokens: 1024,
}

function jsonFetch(body: unknown): FetchLike {
  return (async () =>
    new Response(JSON.stringify(body), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })) as unknown as FetchLike
}

describe('provider usage metadata', () => {
  test('reads Gemini usage metadata', async () => {
    const provider = createGeminiProvider({ apiKey: 'k', model: 'gemini-test' }, jsonFetch({
      candidates: [{ content: { parts: [{ text: '{}' }] } }],
      usageMetadata: { promptTokenCount: 1200, candidatesTokenCount: 80 },
    }))

    const result = await provider.complete(REQUEST, AbortSignal.timeout(1000))

    expect(result.text).toBe('{}')
    expect(result.usage).toEqual({ inputTokens: 1200, outputTokens: 80 })
  })

  test('Gemini without usage metadata returns no usage', async () => {
    const provider = createGeminiProvider({ apiKey: 'k', model: 'gemini-test' }, jsonFetch({
      candidates: [{ content: { parts: [{ text: '{}' }] } }],
    }))

    const result = await provider.complete(REQUEST, AbortSignal.timeout(1000))

    expect(result.text).toBe('{}')
    expect(result.usage).toBeUndefined()
  })

  test('reads Groq usage', async () => {
    const provider = createGroqProvider({ apiKey: 'k', model: 'groq-test' }, jsonFetch({
      choices: [{ message: { content: '{}' } }],
      usage: { prompt_tokens: 300, completion_tokens: 20 },
    }))

    const result = await provider.complete(REQUEST, AbortSignal.timeout(1000))

    expect(result.text).toBe('{}')
    expect(result.usage).toEqual({ inputTokens: 300, outputTokens: 20 })
  })

  test('reads OpenRouter usage', async () => {
    const provider = createOpenRouterProvider({ apiKey: 'k', model: 'or-test' }, jsonFetch({
      choices: [{ message: { content: '{}' } }],
      usage: { prompt_tokens: 500, completion_tokens: 40 },
    }))

    const result = await provider.complete(REQUEST, AbortSignal.timeout(1000))

    expect(result.text).toBe('{}')
    expect(result.usage).toEqual({ inputTokens: 500, outputTokens: 40 })
  })

  test('Cloudflare estimates usage from sizes', async () => {
    const provider = createCloudflareProvider(
      { apiKey: 'k', model: 'cf-test', accountId: 'acct' },
      jsonFetch({ result: { response: 'x'.repeat(40) } }),
    )

    const result = await provider.complete(REQUEST, AbortSignal.timeout(1000))

    expect(result.text).toBe('x'.repeat(40))
    expect(result.usage).toEqual({
      inputTokens: Math.ceil((REQUEST.system.length + REQUEST.user.length) / 4),
      outputTokens: 10,
    })
  })
})

describe('recordProviderTokens', () => {
  test('records token totals for the key and the provider', () => {
    const next = recordProviderTokens(emptyState(), 'gemini', '2026-12-01', 'gemini:1', {
      inputTokens: 10,
      outputTokens: 5,
    })

    expect(next.providers.gemini?.tokensByDay?.['2026-12-01']).toBe(15)
    expect(next.providers.gemini?.keys?.['gemini:1']?.tokensByDay?.['2026-12-01']).toBe(15)
  })

  test('accumulates across calls and days', () => {
    let state = recordProviderTokens(emptyState(), 'groq', '2026-12-01', 'groq:1', {
      inputTokens: 10,
      outputTokens: 5,
    })
    state = recordProviderTokens(state, 'groq', '2026-12-01', 'groq:1', {
      inputTokens: 1,
      outputTokens: 2,
    })
    state = recordProviderTokens(state, 'groq', '2026-12-02', 'groq:1', {
      inputTokens: 7,
      outputTokens: 0,
    })

    expect(state.providers.groq?.tokensByDay).toEqual({ '2026-12-01': 18, '2026-12-02': 7 })
    expect(state.providers.groq?.keys?.['groq:1']?.tokensByDay).toEqual({
      '2026-12-01': 18,
      '2026-12-02': 7,
    })
  })

  test('a zero total is a no-op', () => {
    const initial = emptyState()
    const next = recordProviderTokens(initial, 'groq', '2026-12-01', 'groq:1', {
      inputTokens: 0,
      outputTokens: 0,
    })

    expect(next).toBe(initial)
  })
})