import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { expect, test } from 'vitest'
import { keyFingerprint } from '../../scripts/pipeline/key-pool'
import {
  callsOn,
  emptyDiscovery,
  emptyState,
  findSession,
  itemKey,
  keyReady,
  loadState,
  providerReady,
  pruneState,
  recordProviderCall,
  recordProviderTokens,
  saveSession,
  saveState,
  sessionKey,
  setKeyCooldown,
  setKeyDisabled,
  setProviderCooldown,
  startOrResumeRun,
  syncKeyFingerprints,
  updateItem,
} from '../../scripts/pipeline/state'
import type { ProviderSettings, SessionCheckpoint } from '../../scripts/pipeline/types'

const DAY = '2026-11-27'

function groqSettings(secret: string): ProviderSettings {
  return {
    apiKey: secret,
    model: 'test-model',
    keys: [{ label: 'groq:1', apiKey: secret }],
  }
}

function stateFile(content?: unknown): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'state-'))
  const file = path.join(dir, 'state.json')
  if (content !== undefined) writeFileSync(file, JSON.stringify(content))
  return file
}

test('a missing file returns an empty state', () => {
  const state = loadState(path.join(mkdtempSync(path.join(tmpdir(), 'state-')), 'state.json'))
  expect(state).toEqual(emptyState())
  expect(state.version).toBe(1)
  expect(state.run).toBeNull()
})

test('saveState round-trips and leaves no .tmp file', () => {
  const file = stateFile()
  const state = startOrResumeRun(emptyState(), 'run-1', '2026-11-27T00:00:00.000Z')
  saveState(file, state)
  expect(loadState(file)).toEqual(state)
  expect(existsSync(`${file}.tmp`)).toBe(false)
})

test('invalid JSON throws instead of resetting', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'state-'))
  const file = path.join(dir, 'state.json')
  writeFileSync(file, '{not json')
  expect(() => loadState(file)).toThrow(/corrupt|invalid/i)
})

test('a wrong version throws', () => {
  const file = stateFile({ ...emptyState(), version: 99 })
  expect(() => loadState(file)).toThrow(/version|corrupt/i)
})

test('startOrResumeRun keeps a paused run and replaces a complete one', () => {
  const paused = startOrResumeRun(emptyState(), 'run-1', '2026-11-27T00:00:00.000Z')
  paused.run!.status = 'paused'
  const resumed = startOrResumeRun(paused, 'run-2', '2026-11-28T00:00:00.000Z')
  expect(resumed.run!.runId).toBe('run-1')
  expect(resumed.run!.status).toBe('paused')

  paused.run!.status = 'complete'
  const replaced = startOrResumeRun(paused, 'run-3', '2026-11-29T00:00:00.000Z')
  expect(replaced.run!.runId).toBe('run-3')
  expect(replaced.run!.status).toBe('running')
})

test('updateItem changes only the target item', () => {
  const state = startOrResumeRun(emptyState(), 'run-1', '2026-11-27T00:00:00.000Z')
  state.run!.items['a'] = {
    state: 'pending',
    attempts: 0,
    hash: null,
    lastError: null,
    updatedAt: '2026-11-27T00:00:00.000Z',
  }
  state.run!.items['b'] = { ...state.run!.items['a'] }

  const next = updateItem(state, 'a', {
    state: 'published',
    updatedAt: '2026-11-27T01:00:00.000Z',
  })
  expect(next.run!.items['a'].state).toBe('published')
  expect(next.run!.items['b'].state).toBe('pending')
  // The input state is not mutated.
  expect(state.run!.items['a'].state).toBe('pending')
})

test('itemKey distinguishes two sources sharing one URL', () => {
  expect(itemKey('sindh-endowment', 'https://www.sindh.gov.pk/')).not.toBe(
    itemKey('sindh-matric', 'https://www.sindh.gov.pk/'),
  )
})

test('recordProviderCall increments only the matching day', () => {
  let state = emptyState()
  state = recordProviderCall(state, 'gemini', '2026-11-27')
  state = recordProviderCall(state, 'gemini', '2026-11-27')
  state = recordProviderCall(state, 'gemini', '2026-11-28')
  state = recordProviderCall(state, 'groq', '2026-11-27')

  expect(callsOn(state, '2026-11-27')).toBe(3)
  expect(state.providers.gemini.callsByDay['2026-11-27']).toBe(2)
  expect(state.providers.gemini.callsByDay['2026-11-28']).toBe(1)
  expect(state.providers.groq.callsByDay['2026-11-27']).toBe(1)
})

test('providerReady is false inside a cooldown and true after it', () => {
  const now = new Date('2026-11-27T12:00:00.000Z')
  let state = setProviderCooldown(emptyState(), 'gemini', '2026-11-27T12:15:00.000Z')
  expect(providerReady(state, 'gemini', now)).toBe(false)
  expect(providerReady(state, 'groq', now)).toBe(true)
  expect(providerReady(state, 'gemini', new Date('2026-11-27T12:16:00.000Z'))).toBe(true)
})

test('saved JSON is pretty-printed with a trailing newline', () => {
  const file = stateFile()
  saveState(file, emptyState())
  const raw = readFileSync(file, 'utf8')
  expect(raw.endsWith('\n')).toBe(true)
  expect(raw).toContain('\n  "version": 1')
})

test('recordProviderCall tracks key-level counts alongside provider totals', () => {
  let state = emptyState()
  state = recordProviderCall(state, 'groq', '2026-11-28', 'groq:1')
  state = recordProviderCall(state, 'groq', '2026-11-28', 'groq:2')
  state = recordProviderCall(state, 'groq', '2026-11-28', 'groq:1')

  expect(callsOn(state, '2026-11-28')).toBe(3)
  expect(state.providers.groq.callsByDay['2026-11-28']).toBe(3)
  expect(state.providers.groq.keys?.['groq:1']?.callsByDay['2026-11-28']).toBe(2)
  expect(state.providers.groq.keys?.['groq:2']?.callsByDay['2026-11-28']).toBe(1)
})

test('setKeyCooldown cools only that key, keeping the provider ready if others are free', () => {
  const now = new Date('2026-11-28T12:00:00.000Z')
  let state = emptyState()
  state = recordProviderCall(state, 'groq', '2026-11-28', 'groq:1')
  state = recordProviderCall(state, 'groq', '2026-11-28', 'groq:2')

  state = setKeyCooldown(state, 'groq', 'groq:1', '2026-11-28T12:15:00.000Z', 'rate limit 429')

  expect(keyReady(state, 'groq', 'groq:1', now)).toBe(false)
  expect(keyReady(state, 'groq', 'groq:2', now)).toBe(true)
  // Provider is still ready because groq:2 is ready
  expect(providerReady(state, 'groq', now)).toBe(true)
  expect(state.providers.groq.keys?.['groq:1']?.lastError).toBe('rate limit 429')

  // After cooldown expires, groq:1 is ready again
  expect(keyReady(state, 'groq', 'groq:1', new Date('2026-11-28T12:16:00.000Z'))).toBe(true)
})

test('legacy state without keys parses cleanly and round-trips', () => {
  const legacy = {
    version: 1,
    run: null,
    pages: {},
    sources: {},
    providers: {
      groq: {
        callsByDay: { '2026-11-28': 5 },
        cooldownUntil: null,
        lastError: null,
      },
    },
    lastSuccessfulRun: null,
  }
  const file = stateFile(legacy)
  const loaded = loadState(file)
  expect(loaded.providers.groq.callsByDay['2026-11-28']).toBe(5)
  expect(loaded.providers.groq.keys).toBeUndefined()
  expect(providerReady(loaded, 'groq', new Date())).toBe(true)
})

test('a changed secret clears the key cooldown but keeps its call history', () => {
  let state = emptyState()
  state = recordProviderCall(state, 'groq', DAY, 'groq:1')
  state = syncKeyFingerprints(state, { groq: groqSettings('old-secret') })
  state = setKeyCooldown(state, 'groq', 'groq:1', '2026-11-28T00:00:00.000Z', 'old key')

  state = syncKeyFingerprints(state, { groq: groqSettings('new-secret') })

  const key = state.providers.groq!.keys!['groq:1']!
  expect(key.callsByDay[DAY]).toBe(1)
  expect(key.cooldownUntil).toBeNull()
  expect(key.lastError).toBeNull()
  expect(key.fingerprint).toBe(keyFingerprint('new-secret'))
})

test('the first fingerprint is recorded without clearing an existing cooldown', () => {
  let state = emptyState()
  state = recordProviderCall(state, 'groq', DAY, 'groq:1')
  state = setKeyCooldown(state, 'groq', 'groq:1', '2026-11-28T00:00:00.000Z', 'quota')

  state = syncKeyFingerprints(state, { groq: groqSettings('old-secret') })

  const key = state.providers.groq!.keys!['groq:1']!
  expect(key.cooldownUntil).toBe('2026-11-28T00:00:00.000Z')
  expect(key.fingerprint).toBe(keyFingerprint('old-secret'))
})

test('a disabled key is not ready until its secret changes', () => {
  let state = emptyState()
  state = syncKeyFingerprints(state, {
    gemini: {
      apiKey: 'old-secret',
      model: 'test-model',
      keys: [{ label: 'gemini:3', apiKey: 'old-secret' }],
    },
  })
  state = setKeyDisabled(
    state,
    'gemini',
    'gemini:3',
    '2026-11-27T06:00:00.000Z',
    'project suspended',
  )

  expect(keyReady(state, 'gemini', 'gemini:3', new Date('2027-01-01T00:00:00.000Z'))).toBe(false)
  expect(providerReady(state, 'gemini', new Date('2027-01-01T00:00:00.000Z'))).toBe(false)

  state = syncKeyFingerprints(state, {
    gemini: {
      apiKey: 'replacement',
      model: 'test-model',
      keys: [{ label: 'gemini:3', apiKey: 'replacement' }],
    },
  })
  expect(keyReady(state, 'gemini', 'gemini:3', new Date('2027-01-01T00:00:00.000Z'))).toBe(true)
})


test('pruning keeps today and drops old call history', () => {
  let state = emptyState()
  state = recordProviderCall(state, 'groq', '2026-01-01')
  state = recordProviderCall(state, 'groq', '2026-11-27')
  state = recordProviderCall(state, 'groq', '2026-11-27', 'groq:1')

  const pruned = pruneState(state, new Date('2026-11-27T06:00:00.000Z'))

  expect(pruned.providers.groq?.callsByDay['2026-01-01']).toBeUndefined()
  expect(pruned.providers.groq?.callsByDay['2026-11-27']).toBe(2)
  expect(pruned.providers.groq?.keys?.['groq:1']?.callsByDay['2026-11-27']).toBe(1)
})

test('pruning keeps today and drops old token history', () => {
  let state = emptyState()
  state = recordProviderTokens(state, 'groq', '2026-01-01', 'groq:1', {
    inputTokens: 100,
    outputTokens: 50,
  })
  state = recordProviderTokens(state, 'groq', '2026-11-27', 'groq:1', {
    inputTokens: 10,
    outputTokens: 5,
  })

  const pruned = pruneState(state, new Date('2026-11-27T06:00:00.000Z'))

  expect(pruned.providers.groq?.tokensByDay?.['2026-01-01']).toBeUndefined()
  expect(pruned.providers.groq?.tokensByDay?.['2026-11-27']).toBe(15)
  expect(pruned.providers.groq?.keys?.['groq:1']?.tokensByDay?.['2026-11-27']).toBe(15)
})

test('pruning keeps recent discovery state and caps old queries', () => {
  let state = emptyState()
  state = {
    ...state,
    discovery: {
      ...emptyDiscovery(),
      seenUrls: {
        old: { firstSeenAt: '2025-01-01T00:00:00.000Z', status: 200 },
        recent: { firstSeenAt: '2026-11-01T00:00:00.000Z', status: 200 },
      },
      queries: [
        { id: 'a', text: 'a', round: 1, origin: 'seed', createdAt: '2025-01-01T00:00:00.000Z' },
        { id: 'b', text: 'b', round: 1, origin: 'seed', createdAt: '2026-11-01T00:00:00.000Z' },
        { id: 'c', text: 'c', round: 1, origin: 'seed', createdAt: '2026-11-02T00:00:00.000Z' },
      ],
    },
  }

  const pruned = pruneState(state, new Date('2026-11-27T06:00:00.000Z'), { maxQueries: 2 })

  expect(pruned.discovery?.seenUrls.old).toBeUndefined()
  expect(pruned.discovery?.seenUrls.recent).toBeTruthy()
  expect(pruned.discovery?.queries.map((query) => query.id)).toEqual(['b', 'c'])
})

test('pruning is idempotent and leaves the current run items alone', () => {
  let state = emptyState()
  state = startOrResumeRun(state, 'run-1', '2026-11-27T06:00:00.000Z')
  state = updateItem(state, 'source|url', {
    state: 'pending',
    attempts: 0,
    hash: null,
    lastError: null,
    updatedAt: '2026-11-27T06:00:00.000Z',
  })
  const once = pruneState(state, new Date('2026-11-27T06:00:00.000Z'))
  expect(pruneState(once, new Date('2026-11-27T06:00:00.000Z'))).toEqual(once)
  expect(once.run?.items['source|url']?.state).toBe('pending')
})

function checkpoint(overrides: Partial<SessionCheckpoint> = {}): SessionCheckpoint {
  return {
    seedId: 'seed-1',
    programId: null,
    status: 'researching',
    verification: null,
    passedFields: [],
    attempts: 1,
    notes: 'read the page',
    sources: ['https://www.example.edu/'],
    sourceHashes: { 'https://www.example.edu/': 'hash-a' },
    lastResearchedAt: null,
    turns: 2,
    fetches: 1,
    searches: 0,
    inputTokens: 50,
    outputTokens: 10,
    lastError: null,
    updatedAt: '2026-11-27T06:00:00.000Z',
    ...overrides,
  }
}

test('state written before sessions existed loads with an empty session map', () => {
  const legacy = { ...emptyState() } as unknown as Record<string, unknown>
  delete legacy.sessions
  const state = loadState(stateFile(legacy))
  expect(state.sessions).toEqual({})
})

test('saveSession keys by programId and moves a seed entry forward', () => {
  let state = saveSession(emptyState(), checkpoint())
  expect(sessionKey(state.sessions['seed-1']!)).toBe('seed-1')

  state = saveSession(
    state,
    checkpoint({ programId: 'example', status: 'published', lastResearchedAt: '2026-11-27T06:00:00.000Z' }),
  )

  expect(state.sessions.example?.status).toBe('published')
  expect(state.sessions['seed-1']).toBeUndefined()
  expect(findSession(state, 'example', 'seed-1')?.programId).toBe('example')
  expect(findSession(state, 'missing', 'seed-1')).toBeNull()
})

test('sessions round-trip through the state file', () => {
  const file = stateFile()
  const state = saveSession(emptyState(), checkpoint({ programId: 'example', notes: 'resume me' }))
  saveState(file, state)
  expect(loadState(file).sessions.example?.notes).toBe('resume me')
})

test('pruning drops old finished sessions but keeps unfinished ones', () => {
  let state = emptyState()
  state = saveSession(state, checkpoint({ seedId: 'old-published', programId: 'old-published', status: 'published', updatedAt: '2026-10-01T00:00:00.000Z' }))
  state = saveSession(state, checkpoint({ seedId: 'old-paused', programId: 'old-paused', status: 'paused', updatedAt: '2026-10-01T00:00:00.000Z' }))
  state = saveSession(state, checkpoint({ seedId: 'recent-published', programId: 'recent-published', status: 'published', updatedAt: '2026-11-20T00:00:00.000Z' }))

  const pruned = pruneState(state, new Date('2026-11-27T06:00:00.000Z'))

  expect(pruned.sessions['old-published']).toBeUndefined()
  expect(pruned.sessions['old-paused']).toBeDefined()
  expect(pruned.sessions['recent-published']).toBeDefined()
})
