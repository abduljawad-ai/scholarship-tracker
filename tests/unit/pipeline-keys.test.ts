import { expect, test, vi } from 'vitest'
import {
  buildLimitsRows,
  formatLimits,
  parseKeysArgs,
  runKeysCli,
} from '../../scripts/pipeline/keys'
import { loadConfig } from '../../scripts/pipeline/config'
import { createMemoryStore, emptyState, setKeyDisabled } from '../../scripts/pipeline/state'
import type { FetchLike } from '../../scripts/pipeline/http'

const NOW = new Date('2026-11-27T06:00:00.000Z')
const DAY = '2026-11-27'

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

test('status never prints a configured secret', async () => {
  const lines: string[] = []
  const code = await runKeysCli(
    ['status'],
    { GROQ_API_KEY_1: 'gsk_secret_value' },
    {
      store: createMemoryStore(emptyState()),
      write: (line) => lines.push(line),
      now: () => NOW,
    },
  )
  expect(code).toBe(0)
  expect(lines.join('\n')).not.toContain('gsk_secret_value')
  expect(lines.join('\n')).toContain('groq:1')
})

test('check refuses to spend a call without --live', async () => {
  const fetchImpl = vi.fn<FetchLike>()
  const code = await runKeysCli(
    ['check'],
    { GROQ_API_KEY_1: 'gsk_secret_value' },
    {
      store: createMemoryStore(emptyState()),
      fetchImpl,
      write: () => {},
      now: () => NOW,
    },
  )
  expect(code).toBe(2)
  expect(fetchImpl).not.toHaveBeenCalled()
})

test('check records a successful key and a quota failure with its organization', async () => {
  const store = createMemoryStore(emptyState())
  let calls = 0
  const fetchImpl = vi.fn<FetchLike>(async () => {
    calls += 1
    if (calls === 1) {
      return jsonResponse(
        {
          error: {
            message:
              'Rate limit reached for organization `org_a`. Please try again in 30s.',
          },
        },
        429,
      )
    }
    return jsonResponse({ choices: [{ message: { content: '{"ok":true}' } }] })
  })

  const code = await runKeysCli(
    ['check', '--live'],
    {
      GROQ_API_KEY_1: 'one',
      GROQ_API_KEY_2: 'two',
    },
    { store, fetchImpl, write: () => {}, now: () => NOW },
  )

  expect(code).toBe(0)
  const keys = store.get().providers.groq!.keys!
  expect(keys['groq:1']!.cooldownUntil).toBe('2026-11-27T06:00:30.000Z')
  expect(keys['groq:1']!.orgId).toBe('org_a')
  expect(keys['groq:1']!.callsByDay[DAY] ?? 0).toBe(0)
  expect(keys['groq:2']!.callsByDay[DAY]).toBe(1)
})

test('reset clears a disabled key', async () => {
  let state = emptyState()
  state = setKeyDisabled(state, 'gemini', 'gemini:3', NOW.toISOString(), 'suspended')
  const store = createMemoryStore(state)
  const code = await runKeysCli(['reset', 'gemini:3'], {}, {
    store,
    write: () => {},
    now: () => NOW,
  })
  expect(code).toBe(0)
  expect(store.get().providers.gemini!.keys!['gemini:3']!.disabledAt ?? null).toBeNull()
})

test('parseKeysArgs reads the four commands', () => {
  expect(parseKeysArgs(['status', '--json'])).toEqual({ command: 'status', json: true })
  expect(parseKeysArgs(['check', '--live'])).toEqual({
    command: 'check',
    live: true,
    json: false,
  })
  expect(parseKeysArgs(['limits'])).toEqual({ command: 'limits', json: false })
  expect(parseKeysArgs(['reset', 'gemini:3'])).toEqual({
    command: 'reset',
    label: 'gemini:3',
  })
})

test('parseKeysArgs rejects an unknown flag', () => {
  expect(() => parseKeysArgs(['status', '--turbo'])).toThrow()
  expect(() => parseKeysArgs(['limits', '--turbo'])).toThrow()
})

test('limits prints the effective table and marks env overrides', () => {
  const env = {
    GEMINI_API_KEY: 'gemini-secret',
    GROQ_API_KEY: 'groq-secret',
    GEMINI_RPM: '5',
    GEMINI_RPD: '100',
  }
  const config = loadConfig(env, '/tmp/limits-root')
  const rows = buildLimitsRows(config, env)

  const gemini = rows.find((row) => row.provider === 'gemini')
  expect(gemini).toMatchObject({
    rpm: 5,
    rpd: 100,
    tpm: 250_000,
    source: 'env',
    overrides: ['GEMINI_RPM', 'GEMINI_RPD'],
  })
  expect(rows.find((row) => row.provider === 'groq')?.source).toBe('default')
  expect(rows.find((row) => row.provider === 'openrouter')?.model).toBeNull()

  const table = formatLimits(rows)
  expect(table).toContain('GEMINI_RPM')
  expect(table).toContain('(not configured)')
  expect(table).toContain('A 0 means that window is not enforced')
})
