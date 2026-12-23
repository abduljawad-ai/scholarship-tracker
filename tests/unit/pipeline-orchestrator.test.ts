import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, test, vi } from 'vitest'
import type { AgentTurnResponse, Observation, ResearchSeed } from '../../scripts/pipeline/agent/types'
import { buildSeeds, discoveredProgramProblem, matchProgram, runPipeline } from '../../scripts/pipeline/orchestrator'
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
    // A session must read a page before it can finish: verification checks the
    // draft against the pages the session actually fetched.
    const sawPage = !request.user.includes('(no page read yet)')
    const turn: AgentTurnResponse = sawPage
      ? {
          notes: 'read the page',
          next: { action: 'finish' },
          draft: {
            ...DRAFT,
            title: cited === URL_B ? 'Fulbright Pakistan' : DRAFT.title,
            sources: [{ url: cited, title: null, lastVerified: '2026-12-01' }],
          },
          support: SUPPORT.map((fact) => ({ ...fact, sourceUrl: cited })),
        }
      : { notes: 'starting', next: { action: 'fetch', url: cited, from: cited } }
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
  const config = loadConfig(
    { GEMINI_API_KEY: 'g', GEMINI_API_KEY_2: 'g2', PIPELINE_ENGINE: 'loop' },
    root,
  )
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
    // A source with no registry program id still gets a stable identity: its
    // source id, never a slug of the provider name.
    expect(backlog.every((entry) => entry.programId !== null)).toBe(true)
    const knownIds = new Set(known.map((entry) => entry.programId))
    expect(backlog.some((entry) => knownIds.has(entry.programId))).toBe(false)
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
    // Every candidate keeps its own identity. Falling back to the source id
    // ("search") made five new programs overwrite one `search.json`.
    expect(
      withDiscovery.find((entry) => entry.officialUrl === candidate.officialUrl)?.programId,
    ).toBe(candidate.candidateId)
    expect(withoutDiscovery.some((entry) => entry.officialUrl === candidate.officialUrl)).toBe(false)
  })

  test('unknown sources sharing one provider get distinct program ids', () => {
    const { config } = workspace()
    const seeds = buildSeeds(config, { scope: 'backlog', max: 1000 })
    const ids = seeds.map((entry) => entry.programId)

    expect(new Set(ids).size).toBe(ids.length)
    expect(
      seeds.find((entry) => entry.seedId === 'hec-post-doctoral-fellowship-programme')?.programId,
    ).toBe('hec-post-doctoral-fellowship-programme')
  })

  test('a non-official host candidate is tagged unverified; an official one is not', () => {
    const { config } = workspace()
    const mk = (url: string, sourceId: string) => ({
      candidateId: sourceId,
      title: 'Test Award',
      provider: 'Test Provider',
      country: 'Pakistan',
      officialUrl: url,
      sourceId,
      discoveredAt: '2026-12-01T00:00:00.000Z',
      status: 'pending-review' as const,
    })
    const seeds = buildSeeds(config, {
      scope: 'all',
      max: 500,
      discovery: true,
      candidates: [
        mk('https://smallprivateschool.example/award/', 'local'),
        mk('https://www.chevening.org/another/', 'official'),
      ],
    })
    expect(seeds.find((s) => s.seedId === 'candidate:local')?.verification).toBe('unverified')
    expect(seeds.find((s) => s.seedId === 'candidate:official')?.verification).toBe('verified')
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

  test('an unreadable source is blocked, not failed, and is not retried', async () => {
    const base = deps({ dryRun: false })
    base.config.engine = 'single-pass'
    const complete = vi.fn()
    const result = await runPipeline({
      ...base,
      seeds: [seed()],
      complete,
      fetchPage: async (url: string) => {
        throw new Error(`HTTP 503 for ${url}`)
      },
    } as never)

    expect(result.summary.failed).toEqual([])
    expect(result.report.blocked).toEqual(['chevening'])
    expect(result.report.sessions[0]?.status).toBe('blocked')
    // A second attempt would hit the same unreachable host.
    expect(complete).not.toHaveBeenCalled()
    // Nothing published: the run still reports failed, so the exit code is honest.
    expect(result.summary.status).toBe('failed')
  })

  test('the single-pass engine verifies once, inside its own budget', async () => {
    const base = deps({ dryRun: false })
    base.config.engine = 'single-pass'
    const turns = scriptedPerSeed()
    const routerComplete = vi.fn(async (): Promise<AiResponse> => ({
      text: JSON.stringify({ ok: true, problems: [], fixes: {} }),
      providerId: 'gemini',
      model: 'test',
    }))
    const result = await runPipeline({
      ...base,
      router: { available: () => ['gemini'], complete: routerComplete },
      seeds: [seed()],
      complete: vi.fn(async (request: AiRequest, lease: KeyLease): Promise<AiResponse> => {
        if (request.task === 'verify') {
          return {
            text: JSON.stringify({ ok: true, problems: [], fixes: {} }),
            providerId: 'gemini',
            model: 'test',
            keyLabel: 'gemini:1',
            usage: { inputTokens: 5, outputTokens: 2 },
          }
        }
        return turns(request, lease)
      }),
      fetchPage: async (url: string) => ({ ...PAGE, url, finalUrl: url }),
    } as never)

    expect(result.summary.published).toHaveLength(1)
    // Extract and verify, no second verification through the orchestrator.
    expect(result.report.sessions[0]?.calls).toBe(2)
    expect(result.report.sessions[0]?.verificationProvider).toBe('gemini')
    expect(routerComplete).not.toHaveBeenCalled()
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

  test('publishes as unverified when the verifier passes nothing but a source exists', async () => {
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

    // No field passed, but the session read a real source — show it, badged unverified.
    expect(result.summary.published).toHaveLength(1)
    expect(result.summary.failed).toEqual([])
    expect(result.report.sessions[0]!.verification).toBe('partial')
  })

  test('a zero-pass verification never wipes an existing verified program', async () => {
    const base = deps({ dryRun: false })
    base.config.engine = 'single-pass'
    const sydney = {
      programId: 'university-of-sydney',
      title: 'University of Sydney Scholarships',
      provider: 'University of Sydney',
      providerType: 'university',
      country: 'Australia',
      officialUrl: 'https://www.sydney.edu.au/scholarships/',
      fundedLevels: ['bachelor', 'master'],
      applicantStages: ['intermediate'],
      fields: ['All coursework degrees'],
      eligibility: {
        nationalities: ['PK'],
        ageMax: null,
        minDegree: null,
        minMarks: null,
        englishTest: null,
        experienceYears: null,
        other: ['Must be an international student'],
      },
      funding: {
        type: 'partial',
        tuitionCovered: false,
        monthlyStipend: null,
        currency: 'AUD',
        otherBenefits: ['$60,000 payable for one year'],
      },
      guide: { steps: [], documents: [], tips: [], timeline: [] },
      cycles: [
        {
          cycleId: '2027',
          label: 'Semester 1, 2027',
          dates: { opens: null, deadline: '2026-11-16', resultsDate: null, studyStart: null },
          status: 'closed',
          apply: { url: null, portalName: null, fee: null },
        },
      ],
      sources: [
        {
          url: 'https://www.sydney.edu.au/scholarships/',
          title: null,
          lastVerified: '2026-12-01',
        },
      ],
      verification: 'verified',
      grades: [],
      firstSeen: '2026-12-01T00:00:00.000Z',
      lastUpdated: '2026-12-01T00:00:00.000Z',
    }
    const programPath = path.join(base.config.dataDir, 'university-of-sydney.json')
    writeFileSync(programPath, JSON.stringify(sydney))
    const fixture = readFileSync(
      new URL('../fixtures/scrapers/sydney/scholarships.txt', import.meta.url),
      'utf8',
    )
    const complete = vi.fn(async (request: AiRequest): Promise<AiResponse> => {
      expect(request.task).toBe('verify')
      return {
        text: JSON.stringify({
          ok: false,
          problems: [{ field: 'cycles[0].label', problem: 'no source fact' }],
          fixes: {},
        }),
        providerId: 'gemini',
        model: 'test',
        keyLabel: 'gemini:1',
        usage: { inputTokens: 5, outputTokens: 2 },
      }
    })

    await runPipeline({
      ...base,
      seeds: [
        seed({
          seedId: 'usyd-international-scholarships',
          programId: 'university-of-sydney',
          title: sydney.title,
          provider: sydney.provider,
          country: sydney.country,
          officialUrl: sydney.officialUrl,
          officialHosts: ['sydney.edu.au'],
          pageUrls: [sydney.officialUrl],
        }),
      ],
      complete,
      fetchPage: async (url: string) => ({ ...PAGE, url, finalUrl: url, text: fixture }),
    } as never)

    const stored = JSON.parse(readFileSync(programPath, 'utf8'))
    expect(stored.verification).toBe('verified')
    expect(stored.fundedLevels).toEqual(['bachelor', 'master'])
    expect(stored.applicantStages).toEqual(['intermediate'])
    expect(stored.fields).toEqual(['All coursework degrees'])
    expect(stored.funding.type).toBe('partial')
    expect(stored.funding.currency).toBe('AUD')
    expect(stored.eligibility.other).toEqual(['Must be an international student'])
    expect(stored.cycles[0].dates.deadline).toBe('2026-11-16')
  })

  test('does not publish an unverified draft with no title identity', async () => {
    const base = deps({
      budget: { turns: 1, fetches: 1, searches: 0, images: 0, inputTokens: 1000, outputTokens: 100 },
      router: {
        available: () => ['gemini'],
        complete: async (): Promise<AiResponse> => ({
          text: JSON.stringify({ ok: false, problems: [{ field: 'x', problem: 'x' }], fixes: {} }),
          providerId: 'gemini',
          model: 'test',
        }),
      },
    })
    // Agent finishes with an empty-title draft: an empty card must not publish.
    const noIdentity = vi.fn(async (): Promise<AiResponse> => ({
      text: JSON.stringify({
        notes: 'done',
        next: { action: 'finish' },
        draft: { ...DRAFT, title: '', sources: [{ url: URL_A, title: null, lastVerified: '2026-12-01' }] },
      }),
      providerId: 'gemini',
      model: 'test',
      keyLabel: 'gemini:1',
      usage: { inputTokens: 5, outputTokens: 2 },
    }))
    const result = await runPipeline({
      ...base,
      seeds: [seed()],
      complete: noIdentity,
      fetchPage: async () => PAGE,
    } as never)

    expect(result.summary.published).toHaveLength(0)
    expect(result.summary.failed).toHaveLength(1)
  })

  test('a verifier crash fails one scholarship instead of the whole run', async () => {
    const base = deps({
      router: {
        available: () => ['gemini'],
        complete: async (): Promise<AiResponse> => {
          throw new Error('verifier exploded')
        },
      },
    })
    const result = await runPipeline({
      ...base,
      seeds: [seed()],
      complete: scriptedPerSeed(),
      fetchPage: async () => PAGE,
    } as never)

    expect(result.summary.published).toHaveLength(0)
    expect(result.summary.failed).toHaveLength(1)
    expect(result.report.sessions[0]!.verifier?.warning).toContain('verifier exploded')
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
    // Attempt 1 spends its one turn; the resumed attempt gets three turns
    // (re-read a page, then finish), and this mock never finishes.
    expect(calls).toBe(4)
  })

  test('skips a fresh, unchanged scholarship on the next run', async () => {
    const base = deps({ dryRun: false })
    const fetchImpl = vi.fn(async (input: string | URL | Request) => {
      const url = String(input)
      if (url.endsWith('/robots.txt')) {
        return new Response('User-agent: *\nAllow: /\n', {
          status: 200,
          headers: { 'content-type': 'text/plain' },
        })
      }
      return new Response(
        '<html><body>Applications close on 15 January 2027.</body></html>',
        { status: 200, headers: { 'content-type': 'text/html' } },
      )
    })

    let turn = 0
    const complete = vi.fn(async (): Promise<AiResponse> => {
      turn += 1
      const body: AgentTurnResponse =
        turn === 1
          ? { notes: 'reading the official page', next: { action: 'fetch', url: URL_A, from: URL_A } }
          : {
              notes: 'deadline 2027-01-15',
              next: { action: 'finish' },
              draft: DRAFT,
              support: SUPPORT,
            }
      return {
        text: JSON.stringify(body),
        providerId: 'gemini',
        model: 'test',
        keyLabel: 'gemini:1',
        usage: { inputTokens: 5, outputTokens: 2 },
      }
    })

    const first = await runPipeline({
      ...base,
      seeds: [seed()],
      complete,
      fetchImpl: fetchImpl as never,
    } as never)

    expect(first.summary.published).toHaveLength(1)
    expect(first.report.sessions[0]?.status).toBe('published')
    expect(first.report.sessions[0]?.keys.length).toBeGreaterThan(0)
    expect(first.report.sessions[0]?.verifier?.provider).toBe('gemini')
    expect(first.report.sessions[0]?.verifier?.independent).toBe(false)
    expect(first.report.sessions[0]?.verification).toBe('passed')
    const stored = base.store.get().sessions['chevening-pakistan']
    expect(stored?.status).toBe('published')
    expect(Object.keys(stored?.sourceHashes ?? {})).toContain(URL_A)

    const secondComplete = vi.fn(async (): Promise<AiResponse> => {
      throw new Error('a fresh scholarship must not be researched again')
    })
    const second = await runPipeline({
      ...base,
      seeds: [seed()],
      complete: secondComplete,
      fetchImpl: fetchImpl as never,
    } as never)

    expect(secondComplete).not.toHaveBeenCalled()
    expect(second.summary.published).toHaveLength(0)
    expect(second.summary.skipped).toContain('fresh')
    expect(second.report.sessions[0]?.status).toBe('skipped')
    expect(second.report.sessions[0]?.error).toBe('fresh')
  })

  test('a paused session resumes from its notes on the next run', async () => {
    const base = deps({
      budget: { turns: 1, fetches: 1, searches: 0, images: 0, inputTokens: 1000, outputTokens: 100 },
    })
    const stop = vi.fn(async (): Promise<AiResponse> => {
      const body: AgentTurnResponse = {
        notes: 'the deadline is on the apply page',
        next: { action: 'fetch', url: URL_A, from: URL_A },
      }
      return { text: JSON.stringify(body), providerId: 'gemini', model: 'test', keyLabel: 'gemini:1' }
    })

    const first = await runPipeline({
      ...base,
      seeds: [seed()],
      complete: stop,
      fetchPage: async () => PAGE,
    } as never)

    expect(first.summary.paused).toHaveLength(1)
    expect(base.store.get().sessions['chevening-pakistan']?.status).toBe('paused')
    expect(base.store.get().sessions['chevening-pakistan']?.notes).toContain('deadline is on the apply page')

    let calls = 0
    let firstPrompt = ''
    const finish = vi.fn(async (request: AiRequest): Promise<AiResponse> => {
      calls += 1
      if (calls === 1) firstPrompt = request.user
      const body: AgentTurnResponse =
        calls === 1
          ? { notes: 'resumed, reading the page', next: { action: 'fetch', url: URL_A, from: URL_A } }
          : {
              notes: 'done',
              next: { action: 'finish' },
              draft: DRAFT,
              support: SUPPORT,
            }
      return {
        text: JSON.stringify(body),
        providerId: 'gemini',
        model: 'test',
        keyLabel: 'gemini:1',
        usage: { inputTokens: 5, outputTokens: 2 },
      }
    })

    const second = await runPipeline({
      ...base,
      budget: undefined,
      seeds: [seed()],
      complete: finish,
      fetchPage: async () => PAGE,
    } as never)

    expect(second.summary.published).toHaveLength(1)
    expect(firstPrompt).toContain('deadline is on the apply page')
  })
})
describe('discoveredProgramProblem', () => {
  const now = new Date('2026-12-14T00:00:00Z')
  const draft = (overrides: Record<string, unknown> = {}) =>
    ({
      title: 'Example Scholarship 2027',
      fundedLevels: [],
      applicantStages: [],
      grades: [],
      funding: { type: 'unknown', otherBenefits: [] },
      cycles: [
        {
          status: 'closed',
          dates: { opens: null, deadline: null, resultsDate: null, studyStart: null },
          apply: { url: null },
        },
      ],
      eligibility: { nationalities: [] },
      ...overrides,
    }) as never

  test('rejects an official page that carries no scholarship evidence', () => {
    expect(discoveredProgramProblem(draft(), now)).toBe(
      'discovered page has no scholarship evidence',
    )
  })

  test('accepts a level, a grade, a funding type or a named benefit', () => {
    expect(discoveredProgramProblem(draft({ fundedLevels: ['master'] }), now)).toBeNull()
    expect(discoveredProgramProblem(draft({ grades: ['grade-6'] }), now)).toBeNull()
    expect(
      discoveredProgramProblem(draft({ funding: { type: 'fully-funded', otherBenefits: [] } }), now),
    ).toBeNull()
    expect(
      discoveredProgramProblem(draft({ funding: { type: 'unknown', otherBenefits: ['Laptop'] } }), now),
    ).toBeNull()
  })

  test('rejects a page that only names a deadline', () => {
    expect(
      discoveredProgramProblem(
        draft({
          cycles: [
            {
              status: 'closed',
              dates: { opens: null, deadline: '2027-01-15', resultsDate: null, studyStart: null },
              apply: { url: null },
            },
          ],
        }),
        now,
      ),
    ).toBe('discovered page has no scholarship evidence')
  })

  test('rejects a closed page older than a year', () => {
    expect(
      discoveredProgramProblem(
        draft({
          fundedLevels: ['master'],
          cycles: [
            {
              status: 'closed',
              dates: { opens: null, deadline: '2025-03-13', resultsDate: null, studyStart: null },
              apply: { url: 'https://example.org/apply' },
            },
          ],
        }),
        now,
      ),
    ).toBe('discovered page is out of date')
  })

  test('rejects a stale page from an earlier admission year', () => {
    expect(
      discoveredProgramProblem(
        draft({
          title: 'Undergraduate Fellowship Programme 2024-25',
          fundedLevels: ['bachelor'],
          eligibility: { nationalities: ['PK'] },
        }),
        now,
      ),
    ).toBe('discovered page is out of date')
  })

  test('rejects a nationality list that cannot include a Pakistani student', () => {
    const program = draft({
      fundedLevels: ['master'],
      eligibility: { nationalities: ['TN'] },
    })
    expect(discoveredProgramProblem(program, now)).toBe(
      'discovered page is not open to Pakistani applicants',
    )
    expect(
      discoveredProgramProblem(
        draft({ fundedLevels: ['master'], eligibility: { nationalities: ['PK'] } }),
        now,
      ),
    ).toBeNull()
    expect(
      discoveredProgramProblem(
        draft({ fundedLevels: ['master'], eligibility: { nationalities: ['Global'] } }),
        now,
      ),
    ).toBeNull()
  })
})
