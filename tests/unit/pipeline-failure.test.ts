import { expect, test } from 'vitest'
import { classifyFailure, parseOrgId } from '../../scripts/pipeline/failure'
import {
  ProviderAuthError,
  ProviderQuotaError,
  ProviderRequestError,
} from '../../scripts/pipeline/http'

const GROQ_429 =
  'Rate limit reached for model `openai/gpt-oss-120b` in organization `org_01abc` ' +
  'on tokens per minute (TPM): Limit 8000, Used 7990, Requested 200. ' +
  'Please try again in 1.5s.'

test('a Groq 429 names the organization and keeps its retry hint', () => {
  expect(classifyFailure(new ProviderQuotaError(GROQ_429))).toEqual({
    kind: 'quota',
    cooldownMs: 1500,
    retryAfterMs: 1500,
    orgId: 'org_01abc',
  })
})

test('an explicit retry-after wins over the message hint', () => {
  const result = classifyFailure(new ProviderQuotaError(GROQ_429, 60_000))
  expect(result.retryAfterMs).toBe(60_000)
  expect(result.cooldownMs).toBe(60_000)
})

test('a suspended Gemini project is a permanent key failure', () => {
  const error = new ProviderAuthError(
    "Permission denied: Consumer 'projects/955054200288' has been suspended.",
  )
  expect(classifyFailure(error)).toMatchObject({ kind: 'auth-permanent', cooldownMs: null })
})

test('a deleted service account is a permanent key failure', () => {
  const error = new ProviderAuthError(
    'The bound service account is deleted or disabled. The service account bound to the API key must be active.',
  )
  expect(classifyFailure(error).kind).toBe('auth-permanent')
})

test('a project without the free tier is a permanent key failure', () => {
  const error = new ProviderAuthError(
    'The Gemini API free tier is not available for this project. To use the Gemini API, please set up billing.',
  )
  expect(classifyFailure(error).kind).toBe('auth-permanent')
})

test('a generic 403 is a 24-hour transient cooldown, not a permanent disable', () => {
  expect(classifyFailure(new ProviderAuthError('Forbidden'))).toEqual({
    kind: 'auth-transient',
    cooldownMs: 24 * 60 * 60_000,
    retryAfterMs: null,
    orgId: null,
  })
})

test('a server error is a request failure with no cooldown', () => {
  expect(classifyFailure(new ProviderRequestError('server exploded', 500))).toEqual({
    kind: 'request',
    cooldownMs: null,
    retryAfterMs: null,
    orgId: null,
  })
})

test('an unknown transport error is a network failure with no cooldown', () => {
  expect(classifyFailure(new Error('fetch failed')).kind).toBe('network')
})

test('parseOrgId reads the observed Groq form and leaves other messages alone', () => {
  expect(parseOrgId(GROQ_429)).toBe('org_01abc')
  expect(parseOrgId('Rate limit reached for organization "org_02xyz"')).toBe('org_02xyz')
  expect(parseOrgId('no organization here')).toBeNull()
  expect(parseOrgId(null)).toBeNull()
})
