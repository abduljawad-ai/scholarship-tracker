import { describe, expect, test } from 'vitest'
import { loadConfig } from '../../scripts/pipeline/config'
import { RateLimitScheduler, RequestTooLargeError } from '../../scripts/pipeline/scheduler'
import { createMemoryStore, emptyState, recordProviderCall, setKeyCooldown } from '../../scripts/pipeline/state'
import type { AiRequest, KeyLease, PipelineConfig, ProviderId } from '../../scripts/pipeline/types'

const REQUEST: AiRequest = {
  task: 'extract',
  system: 'SYS',
  user: 'USER',
  temperature: 0,
  maxOutputTokens: 100,
}

function configWithKeys(provider: ProviderId, labels: string[], limits: Partial<Record<ProviderId, { rpm: number; rpd: number; tpm: number; tpd: number }>> = {}): PipelineConfig {
  const config = loadConfig(
    { GEMINI_API_KEY: 'g', GROQ_API_KEY: 'q' },
    '/srv/app',
  )
  config.providers = {
    [provider]: {
      apiKey: 'k',
      model: `${provider}-test`,
      keys: labels.map((label, i) => ({ label, apiKey: `key-${i}` })),
    },
  }
  config.routing = {
    extract: [provider],
    'extract-long': [provider],
    'extract-image': [provider],
    verify: [provider],
    'verify-image': [provider],
    discover: [provider],
  }
  void limits
  return config
}

function configWithLimits(limits: { rpm: number; rpd: number; tpm: number; tpd: number }): PipelineConfig {
  const config = configWithKeys('gemini', ['gemini:1'])
  config.limits = {
    gemini: { providerId: 'gemini', model: 'gemini-test', limits, scope: 'project' },
  }
  config.leaseWaitMs = 1000
  return config
}

describe('RateLimitScheduler', () => {
  test('leases a key exclusively', async () => {
    const scheduler = new RateLimitScheduler({
      config: configWithKeys('gemini', ['gemini:1', 'gemini:2']),
      store: createMemoryStore(),
      now: () => new Date('2026-12-01T10:00:00Z'),
    })

    const a = await scheduler.lease({ task: 'extract', estimatedInputTokens: 100, maxOutputTokens: 100 })
    const b = await scheduler.lease({ task: 'extract', estimatedInputTokens: 100, maxOutputTokens: 100 })

    expect(a.label).not.toBe(b.label)
  })

  test('rotates to the least recently used key after a release', async () => {
    const scheduler = new RateLimitScheduler({
      config: configWithKeys('gemini', ['gemini:1', 'gemini:2', 'gemini:3']),
      store: createMemoryStore(),
      now: () => new Date('2026-12-01T10:00:00Z'),
    })

    const labels: string[] = []
    for (let i = 0; i < 4; i += 1) {
      const lease = await scheduler.lease({ task: 'extract', estimatedInputTokens: 10, maxOutputTokens: 10 })
      labels.push(lease.label)
      lease.release({ usage: { inputTokens: 10, outputTokens: 5 } })
    }

    // The first three calls use three different keys, then the rotation wraps.
    expect(new Set(labels.slice(0, 3)).size).toBe(3)
    expect(labels[3]).toBe(labels[0])
  })

  test('a key at its daily cap is skipped for a healthy key in the pool', async () => {
    const store = createMemoryStore()
    const config = configWithKeys('gemini', ['gemini:1', 'gemini:2'])
    config.limits = {
      gemini: {
        providerId: 'gemini',
        model: 'gemini-test',
        limits: { rpm: 10, rpd: 2, tpm: 100_000, tpd: 1_000_000 },
        scope: 'project',
      },
    }
    for (let i = 0; i < 2; i += 1) {
      store.set(recordProviderCall(store.get(), 'gemini', '2026-12-01', 'gemini:1'))
    }
    const scheduler = new RateLimitScheduler({
      config,
      store,
      now: () => new Date('2026-12-01T10:00:00Z'),
    })

    const lease = await scheduler.lease({ task: 'extract', estimatedInputTokens: 10, maxOutputTokens: 10 })
    expect(lease.label).toBe('gemini:2')
  })

  test('waits for the minute window instead of overshooting RPM', async () => {
    let now = new Date('2026-12-01T10:00:00Z')
    const config = configWithKeys('gemini', ['gemini:1'])
    config.leaseWaitMs = 5 * 60_000
    config.limits = {
      gemini: {
        providerId: 'gemini',
        model: 'gemini-test',
        limits: { rpm: 2, rpd: 100, tpm: 100_000, tpd: 1_000_000 },
        scope: 'project',
      },
    }
    const scheduler = new RateLimitScheduler({
      config,
      store: createMemoryStore(),
      now: () => now,
      sleep: async (ms) => {
        now = new Date(now.getTime() + ms)
      },
    })

    const leases = []
    for (let i = 0; i < 2; i += 1) {
      const lease = await scheduler.lease({ task: 'extract', estimatedInputTokens: 10, maxOutputTokens: 10 })
      leases.push(lease)
      lease.release({ usage: { inputTokens: 10, outputTokens: 10 } })
    }

    const next = await scheduler.lease({ task: 'extract', estimatedInputTokens: 10, maxOutputTokens: 10 })
    expect(now.getTime()).toBeGreaterThanOrEqual(Date.parse('2026-12-01T10:01:00Z'))
    expect(next.label).toBe('gemini:1')
  })

  test('waits for a busy key instead of reporting no capacity', async () => {
    let now = new Date('2026-12-01T10:00:00Z')
    const config = configWithKeys('gemini', ['gemini:1'])
    config.leaseWaitMs = 5_000
    let held: KeyLease | null = null
    const scheduler = new RateLimitScheduler({
      config,
      store: createMemoryStore(),
      now: () => now,
      sleep: async (ms) => {
        now = new Date(now.getTime() + ms)
        // The other session's call returns while we are waiting.
        held?.release({ usage: { inputTokens: 1, outputTokens: 1 } })
        held = null
      },
    })

    held = await scheduler.lease({ task: 'extract', estimatedInputTokens: 10, maxOutputTokens: 10 })
    const second = await scheduler.lease({ task: 'extract', estimatedInputTokens: 10, maxOutputTokens: 10 })

    expect(second.label).toBe('gemini:1')
    second.release()
  })

  test('rejects a call larger than the group TPM', async () => {
    const scheduler = new RateLimitScheduler({
      config: configWithLimits({ rpm: 10, rpd: 10, tpm: 100, tpd: 1000 }),
      store: createMemoryStore(),
    })

    await expect(
      scheduler.lease({ task: 'extract', estimatedInputTokens: 100, maxOutputTokens: 100 }),
    ).rejects.toBeInstanceOf(RequestTooLargeError)
  })

  test('a cooling key is skipped for a healthy one', async () => {
    const store = createMemoryStore()
    const now = new Date('2026-12-01T10:00:00Z')
    store.set(
      setKeyCooldown(store.get(), 'gemini', 'gemini:1', '2026-12-02T00:00:00Z'),
    )
    const scheduler = new RateLimitScheduler({
      config: configWithKeys('gemini', ['gemini:1', 'gemini:2']),
      store,
      now: () => now,
    })

    const lease = await scheduler.lease({ task: 'extract', estimatedInputTokens: 10, maxOutputTokens: 10 })
    expect(lease.label).toBe('gemini:2')
  })

  test('groups Groq keys in one organization', async () => {
    const store = createMemoryStore()
    const now = new Date('2026-12-01T10:00:00Z')
    const state = emptyState()
    state.providers.groq = {
      callsByDay: {},
      cooldownUntil: null,
      lastError: null,
      keys: {
        'groq:1': {
          callsByDay: {},
          cooldownUntil: '2026-12-02T00:00:00Z',
          lastError: 'quota',
          orgId: 'org-1',
        },
        'groq:2': {
          callsByDay: {},
          cooldownUntil: '2026-12-02T00:00:00Z',
          lastError: 'quota',
          orgId: 'org-1',
        },
      },
    }
    store.set(state)
    const scheduler = new RateLimitScheduler({
      config: configWithKeys('groq', ['groq:1', 'groq:2']),
      store,
      now: () => now,
    })

    // Both keys share org-1 and are cooled by the same 429.
    expect(scheduler.available({ task: 'extract' })).toEqual([])
    await expect(
      scheduler.lease({ task: 'extract', estimatedInputTokens: 10, maxOutputTokens: 10 }),
    ).rejects.toBeDefined()
  })

  test('snapshot reports the window and day totals', async () => {
    const store = createMemoryStore()
    const scheduler = new RateLimitScheduler({
      config: configWithKeys('gemini', ['gemini:1']),
      store,
      now: () => new Date('2026-12-01T10:00:00Z'),
    })

    const lease = await scheduler.lease({ task: 'extract', estimatedInputTokens: 10, maxOutputTokens: 10 })
    lease.release({ usage: { inputTokens: 10, outputTokens: 5 } })

    const snapshot = scheduler.snapshot()
    expect(snapshot).toHaveLength(1)
    expect(snapshot[0]!.group).toBe('gemini:gemini:1')
    expect(snapshot[0]!.requests).toBe(1)
    expect(snapshot[0]!.tokens).toBe(15)
    expect(snapshot[0]!.dayRequests).toBe(1)
    expect(snapshot[0]!.dayTokens).toBe(15)
  })

  test('available lists only providers with a free key', async () => {
    const scheduler = new RateLimitScheduler({
      config: configWithKeys('gemini', ['gemini:1']),
      store: createMemoryStore(),
      now: () => new Date('2026-12-01T10:00:00Z'),
    })

    expect(scheduler.available({ task: 'extract' })).toEqual(['gemini'])
    const lease = await scheduler.lease({ task: 'extract', estimatedInputTokens: 10, maxOutputTokens: 10 })
    expect(scheduler.available({ task: 'extract' })).toEqual([])
    lease.release()
    expect(scheduler.available({ task: 'extract' })).toEqual(['gemini'])
  })
})