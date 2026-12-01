import { cpSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, test, vi } from 'vitest'
import type { AgentTurnResponse, Observation, ResearchSeed } from '../../scripts/pipeline/agent/types'
import { buildSeeds, matchProgram, runPipeline } from '../../scripts/pipeline/orchestrator'
import { loadConfig } from '../../scripts/pipeline/config'
import { RateLimitScheduler } from '../../scripts/pipeline/scheduler'
import { createMemoryStore, emptyState } from '../../scripts/pipeline/state'
import type { AiRequest, AiResponse, KeyLease, SourceConfig } from '../../scripts/pipeline/types'
import type { Program } from '../../src/lib/schema'

const URL_A = 'https://www.chevening.org/scholarship/pakistan/'
const URL_B = 'https://www.fulbright.org/pakistan/'

const PAGE: Observation = {
  url: URL_A,
  finalUrl: URL_A,
  status: 200,
  title: null,
  text: 'Applications close on 15 January 2027.',
  truncated: false,
}

const DRAFT = {
  title: 'Chevening Scholarship',
  provider: 'Chevening',
  providerType: 'org' as const,
  country: 'Pakistan',
  fundedLevels: [],
  applicantStages: [],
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
    type: 'unknown' as const,
    tuitionCovered: false,
    monthlyStipend: null,
    currency: null,
    otherBenefits: [],
  },
  guide: { steps: [], documents: [], tips: [], timeline: [] },
  cycles: [
    {
      label: '2027/28',
      status: 'upcoming' as const,
      dates: { opens: null, deadline: '2027-01-15', resultsDate: null, studyStart: null },
      apply: { url: null, portalName: null, fee: null },
    },
  ],
  sources: [{ url: URL_A, title: null, lastVerified: '2026-12-01' }],
}

const SUPPORT = [
  {
    field: 'cycles[0].dates.deadline',
    value: '2027-01-15',
    sourceUrl: URL_A,
    quote: 'Applications close on 15 January 2027.',
  },
]

function seed(overrides: Partial<ResearchSeed> = {}): ResearchSeed {
  return {
    seedId: 'chevening',
    programId: 'chevening-pakistan',
    title: 'Chevening Scholarship',
    provider: 'Chevening',
    country: 'Pakistan',
    officialUrl: URL_A,
    officialHosts: ['chevening.org'],
    ...overrides,
  }
}

function scriptedPerSeed(): (request: AiRequest, lease: KeyLease) => Promise<AiResponse> {
  return vi.fn(async (request: AiRequest, _lease: KeyLease): Promise<AiResponse> => {
    // Cite whichever official page this request is about.
    const cited = request.user.includes('fulbright.org') ? URL_B : URL_A
    const turn: AgentTurnResponse = {
      notes: 'read the page',
      next: { action: 'finish' },
      draft: {
        ...DRAFT,
        title: cited === URL_B ? 'Fulbright Pakistan' : DRAFT.title,
        sources: [{ url: cited, title: null, lastVerified: '2026-12-01' }],
      },
      support: SUPPORT.map((fact) => ({ ...fact, sourceUrl: cited })),
      sectionSources: {},
    }
    return {
      text: JSON.stringify(turn),
      providerId: 'gemini',
      model: 'test',
      keyLabel: 'gemini:1',
      usage: { inputTokens: 5, outputTokens: 2 },
    }
  })
}

function workspace() {
  const root = mkdtempSync(path.join(tmpdir(), 'orchestrator-'))
  mkdirSync(path.join(root, 'pipeline'), { recursive: true })
  mkdirSync(path.join(root, 'src/data/programs'), { recursive: true })
  mkdirSync(path.join(root, 'src/data/leads'), { recursive: true })
  cpSync(
    path.resolve('pipeline/sources.json'),
    path.join(root, 'pipeline/sources.json'),
  )
  writeFileSync(
    path.join(root, 'pipeline/discovered-sources.json'),
    JSON.stringify([]),
  )
  const config = loadConfig({ GEMINI_API_KEY: 'g', GEMINI_API_KEY_2: 'g2' }, root)
  config.promptsDir = path.resolve('pipeline/prompts')
  return { root, config }
}

function deps(overrides: Record<string, unknown> = {}) {
  const { root, config } = workspace()
  const store = createMemoryStore(emptyState())
  const scheduler = new RateLimitScheduler({ config, store })
  return {
    root,
    config,
    store,
    budget: { turns: 5, fetches: 3, searches: 2, images: 0, inputTokens: 100_000, outputTokens: 10_000 },
    router: {
      available: () => ['gemini'],
      complete: async (): Promise<AiResponse> => ({
        text: JSON.stringify({ ok: true, problems: [], fixes: {} }),
        providerId: 'gemini',
        model: 'test',
      }),
    },
    scheduler,
    fetchImpl: (async () => new Response('', { status: 200 })) as never,
    now: new Date('2026-12-01T10:00:00Z'),
    dryRun: true,
    maxItems: 10,
    seedScope: 'all' as const,
    maxSeeds: 10,
    allowLive: false,
    commit: false,
    push: false,
    concurrency: 2,
    runBudgetMs: 60_000,
    ...overrides,
  }
}

describe('buildSeeds', () => {
  test('known and backlog scopes partition the registry', () => {
    const { config } = workspace()
    const known = buildSeeds(config, { scope: 'known', max: 100 })
    const backlog = buildSeeds(config, { scope: 'backlog', max: 100 })

    expect(known.every((entry) => entry.programId !== null)).toBe(true)
    expect(backlog.every((entry) => entry.programId === null)).toBe(true)
    const knownUrls = new Set(known.map((entry) => entry.officialUrl))
    expect(backlog.some((entry) => knownUrls.has(entry.officialUrl))).toBe(false)
  })

  test('adds discovery candidates as seeds only when discovery is enabled', () => {
    const { config } = workspace()
    const candidate = {
      candidateId: 'candidate-1',
      title: 'Example New Scholarship',
      provider: 'Example University',
      country: 'Pakistan',
      officialUrl: 'https://www.example.edu/new-scholarship/',
      sourceId: 'example',
      discoveredAt: '2026-12-01T00:00:00.000Z',
      status: 'pending-review' as const,
    }

    const withDiscovery = buildSeeds(config, {
      scope: 'all',
      max: 500,
      discovery: true,
      candidates: [candidate],
    })
    const withoutDiscovery = buildSeeds(config, { scope: 'all', max: 500 })

    expect(withDiscovery.some((entry) => entry.officialUrl === candidate.officialUrl)).toBe(true)
    expect(withoutDiscovery.some((entry) => entry.officialUrl === candidate.officialUrl)).toBe(false)
  })
})

describe('matchProgram', () => {
  test('matches by programId, then URL', () => {
    const program = {
      programId: 'x',
      title: 'X',
      provider: 'P',
      country: 'Pakistan',
      officialUrl: URL_A,
    } as Program
    const programs = new Map([[program.programId, program]])

    expect(matchProgram(seed({ programId: 'x' }), programs)).toBe(program)
    expect(matchProgram(seed({ programId: null }), programs)).toBe(program)
    expect(matchProgram(seed({ programId: null, officialUrl: 'https://other.example/' }), programs)).toBeNull()
  })
})

describe('runPipeline', () => {
  test('runs two seeds in parallel and publishes both once', async () => {
    const base = deps({ dryRun: false })
    const seeds = [
      seed({ seedId: 'a', programId: 'chevening-pakistan', officialUrl: URL_A }),
      seed({
        seedId: 'b',
        programId: 'fulbright-pakistan',
        title: 'Fulbright Pakistan',
        provider: 'Fulbright',
        officialUrl: URL_B,
        officialHosts: ['fulbright.org'],
      }),
    ]

    const result = await runPipeline({
      ...base,
      seeds,
      complete: scriptedPerSeed(),
      fetchPage: async (url: string) => ({
        ...PAGE,
        url,
        finalUrl: url,
        text:
          url === URL_B
            ? 'Applications close on 15 January 2027.'
            : PAGE.text,
      }),
    } as never)

    expect(result.summary.published).toHaveLength(2)
    expect(result.summary.failed).toEqual([])
    expect(result.report.sessions).toHaveLength(2)
  })

  test('matches two seeds for the same program and takes one lock', async () => {
    const base = deps({})
    const seeds = [
      seed({ seedId: 'a', programId: null, officialUrl: URL_A }),
      seed({ seedId: 'b', programId: null, officialUrl: URL_A }),
    ]
    const result = await runPipeline({
      ...base,
      seeds,
      complete: scriptedPerSeed(),
      fetchPage: async () => PAGE,
    } as never)

    expect(result.summary.published).toHaveLength(1)
    expect(result.summary.skipped).toContain('duplicate-program')
  })

  test('does not publish when the verifier returns no passed fields', async () => {
    const base = deps({
      budget: { turns: 1, fetches: 1, searches: 0, images: 0, inputTokens: 1000, outputTokens: 100 },
      router: {
        available: () => ['gemini'],
        complete: async (): Promise<AiResponse> => ({
          text: JSON.stringify({
            ok: false,
            problems: [
              { field: 'cycles[0].dates.deadline', problem: 'x' },
              { field: 'cycles[0].label', problem: 'x' },
            ],
            fixes: {},
          }),
          providerId: 'gemini',
          model: 'test',
        }),
      },
    })
    const result = await runPipeline({
      ...base,
      seeds: [seed()],
      complete: scriptedPerSeed(),
      fetchPage: async () => PAGE,
    } as never)

    // The only structured field is flagged, so nothing passes and nothing publishes.
    expect(result.summary.published).toHaveLength(0)
    expect(result.summary.failed).toHaveLength(1)
  })

  test('a second budget stop leaves the session paused', async () => {
    let calls = 0
    const complete = vi.fn(async (): Promise<AiResponse> => {
      calls += 1
      const turn: AgentTurnResponse = {
        notes: 'still reading',
        next: { action: 'fetch', url: URL_A, from: 'https://www.chevening.org/' },
      }
      return { text: JSON.stringify(turn), providerId: 'gemini', model: 'test' }
    })

    const base = deps({
      budget: { turns: 1, fetches: 1, searches: 0, images: 0, inputTokens: 1000, outputTokens: 100 },
    })
    const result = await runPipeline({
      ...base,
      seeds: [seed()],
      complete,
      fetchPage: async () => PAGE,
    } as never)

    expect(result.summary.paused).toHaveLength(1)
    expect(calls).toBe(2)
  })
})