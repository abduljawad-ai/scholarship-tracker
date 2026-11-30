import path from 'node:path'
import { expect, test, vi } from 'vitest'
import { parseBatchVerification, verifyFacts } from '../../scripts/pipeline/verify-batch'
import { VerificationParseError, type VerifiableFact } from '../../scripts/pipeline/verify'
import type { FetchLike } from '../../scripts/pipeline/http'
import type { AiRequest, PageSnapshot, Router } from '../../scripts/pipeline/types'

const PAGE_URL = 'https://www.chevening.org/scholarships/'
const PROMPTS_DIR = path.resolve('pipeline/prompts')
const fakeFetchOk: FetchLike = async () => new Response(null, { status: 200 })

const SNAPSHOT: PageSnapshot = {
  url: PAGE_URL,
  finalUrl: PAGE_URL,
  status: 200,
  contentType: 'text/html',
  hash: 'abc',
  text: [
    'Chevening Scholarships applications open on 1 August 2027 and close on 3 November 2027.',
    'Apply at https://www.chevening.org/scholarships/apply/ before the deadline.',
  ].join('\n'),
}

const DEADLINE_FACT: VerifiableFact = {
  field: 'deadline',
  value: '2027-11-03',
  quote: 'close on 3 November 2027',
  sourceUrl: PAGE_URL,
}

const APPLY_FACT: VerifiableFact = {
  field: 'applyUrl',
  value: 'https://www.chevening.org/scholarships/apply/',
  quote: 'Apply at https://www.chevening.org/scholarships/apply/',
  sourceUrl: PAGE_URL,
}

function routerAnswering(body: unknown): Router {
  return {
    available: () => ['gemini'],
    complete: async () => ({
      text: JSON.stringify(body),
      providerId: 'gemini' as const,
      model: 'test-model',
    }),
  }
}

const OPTIONS = {
  today: '2026-11-30',
  officialHosts: ['www.chevening.org'],
  fetchImpl: fakeFetchOk,
}

test('two facts produce one verifier call and two verified results', async () => {
  const complete = vi.fn(async (_request: AiRequest) => ({
    text: JSON.stringify({
      results: [
        { id: 'deadline-0', agreed: true, quote: 'close on 3 November 2027', reason: 'stated' },
        {
          id: 'applyUrl-0',
          agreed: true,
          quote: 'Apply at https://www.chevening.org/scholarships/apply/',
          reason: 'linked',
        },
      ],
    }),
    providerId: 'gemini' as const,
    model: 'test-model',
  }))
  const router: Router = { available: () => ['gemini'], complete }

  const results = await verifyFacts(
    router,
    [
      { id: 'deadline-0', fact: DEADLINE_FACT },
      { id: 'applyUrl-0', fact: APPLY_FACT },
    ],
    SNAPSHOT,
    ['groq'],
    PROMPTS_DIR,
    OPTIONS,
  )

  expect(complete).toHaveBeenCalledTimes(1)
  expect(results.get('deadline-0')?.status).toBe('verified')
  expect(results.get('applyUrl-0')?.status).toBe('verified')
})

test('a missing id is provisional even when the other facts are verified', async () => {
  const router = routerAnswering({
    results: [
      { id: 'deadline-0', agreed: true, quote: 'close on 3 November 2027', reason: 'stated' },
    ],
  })

  const results = await verifyFacts(
    router,
    [
      { id: 'deadline-0', fact: DEADLINE_FACT },
      { id: 'applyUrl-0', fact: APPLY_FACT },
    ],
    SNAPSHOT,
    ['groq'],
    PROMPTS_DIR,
    OPTIONS,
  )

  expect(results.get('deadline-0')?.status).toBe('verified')
  expect(results.get('applyUrl-0')).toMatchObject({
    status: 'provisional',
    reason: expect.stringContaining('did not return'),
  })
})

test('malformed batch JSON falls back to one call per fact', async () => {
  let calls = 0
  const complete = vi.fn(async () => {
    calls += 1
    if (calls === 1) return { text: 'not json', providerId: 'gemini' as const, model: 'm' }
    return {
      text: JSON.stringify({ agreed: true, quote: 'close on 3 November 2027', reason: 'stated' }),
      providerId: 'gemini' as const,
      model: 'm',
    }
  })
  const router: Router = { available: () => ['gemini'], complete }

  const results = await verifyFacts(
    router,
    [{ id: 'deadline-0', fact: DEADLINE_FACT }],
    SNAPSHOT,
    ['groq'],
    PROMPTS_DIR,
  )

  expect(complete).toHaveBeenCalledTimes(2)
  expect(results.get('deadline-0')?.status).toBe('verified')
})

test('a duplicate id is a parse error, so the safe fallback runs', () => {
  expect(() =>
    parseBatchVerification(
      JSON.stringify({
        results: [
          { id: 'a', agreed: true, quote: 'q', reason: 'r' },
          { id: 'a', agreed: true, quote: 'q', reason: 'r' },
        ],
      }),
      ['a'],
    ),
  ).toThrow(VerificationParseError)
})
