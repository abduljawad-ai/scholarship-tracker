import { describe, expect, test } from 'vitest'
import { defaultLimits, loadLimits } from '../../scripts/pipeline/limits'

describe('defaultLimits', () => {
  test('returns the §11 table', () => {
    expect(defaultLimits('groq', 'llama').limits).toEqual({
      rpm: 30,
      rpd: 1000,
      tpm: 8000,
      tpd: 200_000,
    })
    expect(defaultLimits('gemini', 'gemini-test').limits).toEqual({
      rpm: 10,
      rpd: 250,
      tpm: 250_000,
      tpd: 1_000_000,
    })
    expect(defaultLimits('cloudflare', 'cf').scope).toBe('account')
    expect(defaultLimits('openrouter', 'or').scope).toBe('account')
    expect(defaultLimits('gemini', 'g').scope).toBe('project')
    expect(defaultLimits('groq', 'l').scope).toBe('org')
  })

  test('each call returns a fresh copy', () => {
    const a = defaultLimits('groq', 'm')
    a.limits.rpm = 999
    expect(defaultLimits('groq', 'm').limits.rpm).toBe(30)
  })
})

describe('loadLimits', () => {
  test('env overrides win over the defaults', () => {
    const limits = loadLimits({ GEMINI_RPM: '20', GROQ_TPD: '5000' })

    expect(limits.gemini?.limits.rpm).toBe(20)
    expect(limits.gemini?.limits.rpd).toBe(250)
    expect(limits.groq?.limits.tpd).toBe(5000)
    expect(limits.cloudflare?.limits.rpm).toBe(20)
  })

  test('an invalid override falls back to the default', () => {
    const limits = loadLimits({ GEMINI_RPM: 'nope' })
    expect(limits.gemini?.limits.rpm).toBe(10)
  })
})