import { describe, expect, test, vi } from 'vitest'
import {
  keyPages,
  nearestDeadlineDays,
  recheckProgram,
  retryHoldDays,
  shouldResearch,
} from '../../scripts/pipeline/recheck'
import type { SessionCheckpoint } from '../../scripts/pipeline/types'
import type { Program } from '../../src/lib/schema'

const URL = 'https://www.example.edu/scholarships/example'
const APPLY = 'https://apply.example.edu/'
const NOW = new Date('2026-12-01T10:00:00.000Z')

function program(overrides: Partial<Program> = {}): Program {
  return {
    programId: 'example',
    title: 'Example Scholarship',
    provider: 'Example University',
    providerType: 'university',
    country: 'Pakistan',
    officialUrl: URL,
    fundedLevels: ['bachelor'],
    applicantStages: ['bachelor'],
    fields: [],
    eligibility: {
      nationalities: [],
      ageMax: null,
      minDegree: null,
      minMarks: null,
      englishTest: null,
      experienceYears: null,
      other: [],
    },
    funding: {
      type: 'unknown',
      tuitionCovered: false,
      monthlyStipend: null,
      currency: null,
      otherBenefits: [],
    },
    guide: { steps: [], documents: [], tips: [], timeline: [] },
    cycles: [
      {
        cycleId: '2027',
        label: '2027 cycle',
        dates: { opens: null, deadline: '2027-01-15', resultsDate: null, studyStart: null },
        status: 'open',
        apply: { url: APPLY, portalName: null, fee: null },
      },
    ],
    sources: [{ url: URL, title: null, lastVerified: '2026-11-29' }],
    verification: 'verified',
    grades: [],
    firstSeen: '2026-11-01T00:00:00.000Z',
    lastUpdated: '2026-11-29T00:00:00.000Z',
    ...overrides,
  }
}

function checkpoint(overrides: Partial<SessionCheckpoint> = {}): SessionCheckpoint {
  return {
    seedId: 'example',
    programId: 'example',
    status: 'published',
    verification: 'passed',
    passedFields: ['title'],
    attempts: 1,
    notes: 'read the official page',
    sources: [URL],
    sourceHashes: { [URL]: 'hash-a' },
    lastResearchedAt: '2026-11-29T10:00:00.000Z',
    turns: 4,
    fetches: 2,
    searches: 0,
    inputTokens: 100,
    outputTokens: 20,
    lastError: null,
    updatedAt: '2026-11-29T10:00:00.000Z',
    ...overrides,
  }
}

const base = {
  program: program(),
  checkpoint: checkpoint(),
  now: NOW,
  recheckDays: 7,
  recheckNearDays: 30,
  force: false,
  currentHashes: { [URL]: 'hash-a' },
  checkedUrls: [URL],
}

describe('shouldResearch', () => {
  test('skips a fresh, unchanged published program', () => {
    expect(shouldResearch(base)).toEqual({ research: false, reason: 'fresh' })
  })

  test('re-researches when a tracked source hash changes', () => {
    expect(
      shouldResearch({ ...base, currentHashes: { [URL]: 'hash-b' } }),
    ).toEqual({ research: true, reason: 'source-changed' })
  })

  test('re-researches when a key page could not be fetched', () => {
    expect(
      shouldResearch({ ...base, currentHashes: {}, checkedUrls: [URL] }),
    ).toEqual({ research: true, reason: 'recheck-failed' })
  })

  test('re-researches when a key page has no stored baseline', () => {
    expect(
      shouldResearch({ ...base, checkpoint: checkpoint({ sourceHashes: {} }) }),
    ).toEqual({ research: true, reason: 'untracked-source' })
  })

  test('re-researches near a deadline even when fresh', () => {
    const nearDeadline = program({
      cycles: [
        {
          cycleId: '2027',
          label: '2027 cycle',
          dates: { opens: null, deadline: '2026-12-20', resultsDate: null, studyStart: null },
          status: 'open',
          apply: { url: APPLY, portalName: null, fee: null },
        },
      ],
    })
    expect(shouldResearch({ ...base, program: nearDeadline })).toEqual({
      research: true,
      reason: 'near-deadline',
    })
  })

  test('re-researches a stale session', () => {
    expect(
      shouldResearch({
        ...base,
        checkpoint: checkpoint({ lastResearchedAt: '2026-11-01T10:00:00.000Z' }),
      }),
    ).toEqual({ research: true, reason: 'stale' })
  })

  test('a closed program gets the wider window', () => {
    const closed = program({
      cycles: [
        {
          cycleId: '2026',
          label: '2026 cycle',
          dates: { opens: null, deadline: '2026-01-15', resultsDate: null, studyStart: null },
          status: 'closed',
          apply: { url: null, portalName: null, fee: null },
        },
      ],
    })
    const aged = checkpoint({ lastResearchedAt: '2026-11-10T10:00:00.000Z' })

    expect(
      shouldResearch({ ...base, program: closed, checkpoint: aged, recheckClosedDays: 30 }),
    ).toEqual({ research: false, reason: 'fresh' })
  })

  test('force, a missing checkpoint, and an unpublished session all run', () => {
    expect(shouldResearch({ ...base, force: true })).toEqual({
      research: true,
      reason: 'forced',
    })
    expect(shouldResearch({ ...base, checkpoint: null })).toEqual({
      research: true,
      reason: 'no-checkpoint',
    })
    expect(
      shouldResearch({ ...base, checkpoint: checkpoint({ status: 'paused' }) }),
    ).toEqual({ research: true, reason: 'not-published' })
  })
})

describe('keyPages', () => {
  test('checks the seed, the apply page, and up to two rotating sources', () => {
    const many = program({
      sources: [
        { url: URL, title: null, lastVerified: '2026-11-29' },
        { url: 'https://www.example.edu/a', title: null, lastVerified: '2026-11-29' },
        { url: 'https://www.example.edu/b', title: null, lastVerified: '2026-11-29' },
        { url: 'https://www.example.edu/c', title: null, lastVerified: '2026-11-29' },
      ],
    })

    const pages = keyPages(many, NOW, '2026-12-01')

    expect(pages).toContain(URL)
    expect(pages).toContain(APPLY)
    expect(pages).toHaveLength(4)
    expect(new Set(pages).size).toBe(4)
  })

  test('nearestDeadlineDays ignores closed cycles', () => {
    const closed = program({
      cycles: [
        {
          cycleId: '2026',
          label: '2026 cycle',
          dates: { opens: null, deadline: '2026-01-15', resultsDate: null, studyStart: null },
          status: 'closed',
          apply: { url: null, portalName: null, fee: null },
        },
      ],
    })

    expect(nearestDeadlineDays(closed, '2026-12-01')).toBeNull()
    expect(nearestDeadlineDays(program(), '2026-12-01')).toBe(45)
  })
})

describe('recheckProgram', () => {
  test('does not fetch when there is no published session', async () => {
    const fetchImpl = vi.fn()
    const result = await recheckProgram({
      program: program(),
      checkpoint: null,
      now: NOW,
      recheckDays: 7,
      recheckNearDays: 30,
      force: false,
      fetchImpl: fetchImpl as never,
    })

    expect(result).toMatchObject({ research: true, reason: 'no-checkpoint' })
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  test('hashes the key pages and skips when they still match', async () => {
    const fetchImpl = vi.fn(async () =>
      new Response('<html><body>Applications open.</body></html>', {
        status: 200,
        headers: { 'content-type': 'text/html' },
      }),
    )

    const first = await recheckProgram({
      program: program(),
      checkpoint: checkpoint({ sourceHashes: {} }),
      now: NOW,
      recheckDays: 7,
      recheckNearDays: 30,
      force: false,
      fetchImpl: fetchImpl as never,
    })

    expect(first.checked).toEqual([URL, APPLY])
    expect(Object.keys(first.hashes)).toEqual([URL, APPLY])

    const second = await recheckProgram({
      program: program(),
      checkpoint: checkpoint({ sourceHashes: first.hashes }),
      now: NOW,
      recheckDays: 7,
      recheckNearDays: 30,
      force: false,
      fetchImpl: fetchImpl as never,
    })

    expect(second).toMatchObject({ research: false, reason: 'fresh' })
  })

  test('a failed fetch is a warning and blocks the skip', async () => {
    const fetchImpl = vi.fn(async () => {
      throw new Error('HTTP 403')
    })

    const result = await recheckProgram({
      program: program(),
      checkpoint: checkpoint(),
      now: NOW,
      recheckDays: 7,
      recheckNearDays: 30,
      force: false,
      fetchImpl: fetchImpl as never,
    })

    expect(result.research).toBe(true)
    expect(result.reason).toBe('recheck-failed')
    expect(result.checked).toEqual([])
    expect(result.warnings.some((warning) => warning.includes('Re-check fetch failed'))).toBe(true)
  })
})

describe('retryHoldDays', () => {
  test('the first two failed attempts may retry on the next run', () => {
    expect(retryHoldDays('failed', 1)).toBe(0)
    expect(retryHoldDays('blocked', 2)).toBe(0)
  })

  test('the wait doubles after that and caps at a month', () => {
    expect(retryHoldDays('blocked', 3)).toBe(1)
    expect(retryHoldDays('blocked', 4)).toBe(2)
    expect(retryHoldDays('blocked', 5)).toBe(4)
    expect(retryHoldDays('blocked', 25)).toBe(30)
  })

  test('a published session and a budget pause are never held', () => {
    expect(retryHoldDays('published', 20)).toBe(0)
    expect(retryHoldDays('paused', 20)).toBe(0)
  })
})
