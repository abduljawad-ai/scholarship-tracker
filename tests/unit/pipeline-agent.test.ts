import { describe, expect, test, vi } from 'vitest'
import { runResearchSession } from '../../scripts/pipeline/agent/session'
import type { AgentTurnResponse, Observation, ResearchSeed } from '../../scripts/pipeline/agent/types'
import { loadConfig } from '../../scripts/pipeline/config'
import { RateLimitScheduler } from '../../scripts/pipeline/scheduler'
import { createMemoryStore, emptyState } from '../../scripts/pipeline/state'
import type { AiRequest, AiResponse, KeyLease } from '../../scripts/pipeline/types'

const SEED: ResearchSeed = {
  seedId: 'chevening',
  programId: null,
  title: 'Chevening Scholarship',
  provider: 'Chevening',
  country: 'Pakistan',
  officialUrl: 'https://www.chevening.org/scholarship/pakistan/',
  officialHosts: ['chevening.org'],
}

const PAGE: Observation = {
  url: SEED.officialUrl,
  finalUrl: SEED.officialUrl,
  status: 200,
  title: 'Chevening Pakistan',
  text: 'Applications close on 15 January 2027. Apply at https://apply.chevening.org/.',
  truncated: false,
}

const DRAFT = {
  title: 'Chevening Scholarship',
  provider: 'Chevening',
  providerType: 'org' as const,
  country: 'Pakistan',
  fundedLevels: ['master'],
  applicantStages: ['bachelor'],
  fields: ['All subjects'],
  eligibility: {
    nationalities: ['PK'],
    ageMax: null,
    minDegree: null,
    minMarks: null,
    englishTest: null,
    experienceYears: null,
    other: [],
  },
  funding: {
    type: 'fully-funded' as const,
    tuitionCovered: true,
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
      apply: { url: 'https://apply.chevening.org/', portalName: null, fee: null },
    },
  ],
  sources: [{ url: SEED.officialUrl, title: null, lastVerified: '2026-12-01' }],
}

const SUPPORT = [
  {
    field: 'cycles[0].dates.deadline',
    value: '2027-01-15',
    sourceUrl: SEED.officialUrl,
    quote: 'Applications close on 15 January 2027.',
  },
  {
    field: 'cycles[0].apply.url',
    value: 'https://apply.chevening.org/',
    sourceUrl: SEED.officialUrl,
    quote: 'Apply at https://apply.chevening.org/.',
  },
]

function scripted(turns: AgentTurnResponse[]) {
  let index = 0
  return vi.fn(async (_request: AiRequest, _lease: KeyLease): Promise<AiResponse> => {
    const turn = turns[Math.min(index, turns.length - 1)]!
    index += 1
    return {
      text: JSON.stringify(turn),
      providerId: 'gemini',
      model: 'test',
      keyLabel: 'gemini:1',
      usage: { inputTokens: 10, outputTokens: 5 },
    }
  })
}

function deps(overrides: Record<string, unknown> = {}) {
  const config = loadConfig({ GEMINI_API_KEY: 'g' }, '/srv/app')
  config.promptsDir = new URL('../../pipeline/prompts', import.meta.url).pathname
  const store = createMemoryStore(emptyState())
  const scheduler = new RateLimitScheduler({ config, store })
  return {
    config,
    store,
    scheduler,
    fetchImpl: (async () => new Response('', { status: 200 })) as never,
    seed: SEED,
    existing: null,
    budget: { turns: 5, fetches: 3, searches: 2, images: 0, inputTokens: 100_000, outputTokens: 10_000 },
    ...overrides,
  }
}

describe('runResearchSession', () => {
  test('fetches, compacts notes, and finishes with a draft', async () => {
    const turns: AgentTurnResponse[] = [
      {
        notes: 'chevening page',
        next: { action: 'fetch', url: SEED.officialUrl, from: 'https://www.chevening.org/' },
      },
      { notes: 'deadline 2027-01-15', next: { action: 'finish' }, draft: DRAFT, support: SUPPORT, sectionSources: {} },
    ]

    const result = await runResearchSession({
      ...deps(),
      complete: scripted(turns),
      fetchPage: async () => PAGE,
    } as never)

    expect(result.status).toBe('finished')
    expect(result.draft?.cycles[0]!.dates.deadline).toBe('2027-01-15')
    expect(result.draft?.cycles[0]!.apply.url).toBe('https://apply.chevening.org/')
    expect(result.turns).toBe(2)
    expect(result.fetches).toBe(1)
  })

  test('drops a structured fact with no support', async () => {
    const result = await runResearchSession({
      ...deps(),
      complete: scripted([
        { notes: 'x', next: { action: 'finish' }, draft: DRAFT, support: [], sectionSources: {} },
      ]),
      fetchPage: async () => PAGE,
    } as never)

    expect(result.status).toBe('finished')
    expect(result.draft?.cycles[0]!.dates.deadline).toBeNull()
    expect(result.draft?.cycles[0]!.apply.url).toBeNull()
  })

  test('drops a fact whose quote is not on the cited page', async () => {
    const result = await runResearchSession({
      ...deps(),
      complete: scripted([
        {
          notes: 'x',
          next: { action: 'finish' },
          draft: DRAFT,
          support: [
            {
              field: 'cycles[0].dates.deadline',
              value: '2027-01-15',
              sourceUrl: SEED.officialUrl,
              quote: 'A sentence that is nowhere on the page.',
            },
          ],
          sectionSources: {},
        },
      ]),
      fetchPage: async () => PAGE,
    } as never)

    expect(result.draft?.cycles[0]!.dates.deadline).toBeNull()
  })

  test('stops at the turn budget and checkpoints the notes', async () => {
    const result = await runResearchSession({
      ...deps({ budget: { turns: 1, fetches: 1, searches: 0, images: 0, inputTokens: 1000, outputTokens: 100 } }),
      complete: scripted([
        { notes: 'chevening page read', next: { action: 'fetch', url: SEED.officialUrl, from: 'https://www.chevening.org/' } },
      ]),
      fetchPage: async () => PAGE,
    } as never)

    expect(result.status).toBe('budget')
    expect(result.notes).toContain('chevening')
  })

  test('accounts tokens across turns', async () => {
    const result = await runResearchSession({
      ...deps(),
      complete: scripted([
        { notes: 'a', next: { action: 'finish' }, draft: DRAFT, support: SUPPORT, sectionSources: {} },
      ]),
      fetchPage: async () => PAGE,
    } as never)

    expect(result.inputTokens).toBe(10)
    expect(result.outputTokens).toBe(5)
  })

  test('a search with no fetchable official page warns', async () => {
    const result = await runResearchSession({
      ...deps(),
      complete: scripted([
        { notes: 'a', next: { action: 'search', query: 'chevening deadline' } },
        { notes: 'b', next: { action: 'finish' }, draft: DRAFT, support: SUPPORT, sectionSources: {} },
      ]),
      search: async () => [
        {
          query: 'chevening deadline',
          url: 'https://scholars4dev.com/x',
          title: 'List',
          snippet: 's',
          provider: 'brave',
          allowed: false,
          fetchable: false,
        },
      ],
    } as never)

    expect(result.warnings.some((w) => w.includes('no fetchable'))).toBe(true)
  })
})