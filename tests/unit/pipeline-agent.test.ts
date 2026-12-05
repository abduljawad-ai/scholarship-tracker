import { describe, expect, test, vi } from 'vitest'
import { createAgentTools } from '../../scripts/pipeline/agent/tools'
import { parseAgentTurn, TURN_RESPONSE_SCHEMA } from '../../scripts/pipeline/agent/prompt'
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
      { notes: 'deadline 2027-01-15', next: { action: 'finish' }, draft: DRAFT, support: SUPPORT },
    ]

    const complete = scripted(turns)
    const result = await runResearchSession({
      ...deps({
        budget: { turns: 2, fetches: 3, searches: 2, images: 0, inputTokens: 100_000, outputTokens: 10_000 },
      }),
      complete,
      fetchPage: async () => PAGE,
    } as never)

    expect(result.status).toBe('finished')
    expect(result.draft?.cycles[0]!.dates.deadline).toBe('2027-01-15')
    expect(result.draft?.cycles[0]!.apply.url).toBe('https://apply.chevening.org/')
    expect(result.turns).toBe(2)
    expect(result.fetches).toBe(1)
    expect(result.quoteDrops).toBe(0)
    expect(result.pack?.pages).toBe(1)
    expect(result.pack?.deadlineFirst).toBe(true)
    expect(complete.mock.calls[0]![0].responseSchema).toBe(TURN_RESPONSE_SCHEMA)
  })

  test('counts a support fact whose quote is not on the page', async () => {
    const result = await runResearchSession({
      ...deps(),
      complete: scripted([
        {
          notes: 'read the page',
          next: { action: 'fetch', url: SEED.officialUrl, from: 'https://www.chevening.org/' },
        },
        {
          notes: 'x',
          next: { action: 'finish' },
          draft: DRAFT,
          support: [
            ...SUPPORT,
            {
              field: 'title',
              value: 'Chevening',
              sourceUrl: SEED.officialUrl,
              quote: 'A sentence that is not on the page.',
            },
          ],
        },
      ]),
      fetchPage: async () => PAGE,
    } as never)

    expect(result.status).toBe('finished')
    expect(result.quoteDrops).toBe(1)
    expect(result.support).toHaveLength(SUPPORT.length)
  })

  test('drops a guide list with no support fact', async () => {
    const draft = { ...DRAFT, guide: { ...DRAFT.guide, steps: ['Apply online'] } }
    const result = await runResearchSession({
      ...deps(),
      complete: scripted([
        {
          notes: 'read the page',
          next: { action: 'fetch', url: SEED.officialUrl, from: 'https://www.chevening.org/' },
        },
        { notes: 'x', next: { action: 'finish' }, draft, support: SUPPORT },
      ]),
      fetchPage: async () => PAGE,
    } as never)

    expect(result.status).toBe('finished')
    expect(result.draft?.guide.steps).toEqual([])
  })

  test('keeps a guide list whose support quote is on the page', async () => {
    const draft = { ...DRAFT, guide: { ...DRAFT.guide, steps: ['Apply online'] } }
    const result = await runResearchSession({
      ...deps(),
      complete: scripted([
        {
          notes: 'read the page',
          next: { action: 'fetch', url: SEED.officialUrl, from: 'https://www.chevening.org/' },
        },
        {
          notes: 'x',
          next: { action: 'finish' },
          draft,
          support: [
            ...SUPPORT,
            {
              field: 'guide.steps',
              value: ['Apply online'],
              sourceUrl: SEED.officialUrl,
              quote: 'Apply at https://apply.chevening.org/.',
            },
          ],
        },
      ]),
      fetchPage: async () => PAGE,
    } as never)

    expect(result.status).toBe('finished')
    expect(result.draft?.guide.steps).toEqual(['Apply online'])
  })

  test('drops a structured fact with no support', async () => {
    const result = await runResearchSession({
      ...deps(),
      complete: scripted([
      {
        notes: 'read the page',
        next: { action: 'fetch', url: SEED.officialUrl, from: 'https://www.chevening.org/' },
      },
        { notes: 'x', next: { action: 'finish' }, draft: DRAFT, support: [] },
      ]),
      fetchPage: async () => PAGE,
    } as never)

    expect(result.status).toBe('finished')
    expect(result.draft?.cycles[0]!.dates.deadline).toBeNull()
    expect(result.draft?.cycles[0]!.apply.url).toBeNull()
  })

  test('reads the official page when the model tries to finish first', async () => {
    const result = await runResearchSession({
      ...deps(),
      complete: scripted([
        { notes: 'guess', next: { action: 'finish' }, draft: DRAFT, support: SUPPORT },
        { notes: 'deadline 2027-01-15', next: { action: 'finish' }, draft: DRAFT, support: SUPPORT },
      ]),
      fetchPage: async () => PAGE,
    } as never)

    expect(result.status).toBe('finished')
    expect(result.fetches).toBe(1)
    expect(result.draft?.cycles[0]!.dates.deadline).toBe('2027-01-15')
  })

  test('drops a fact whose quote is not on the cited page', async () => {
    const result = await runResearchSession({
      ...deps(),
      complete: scripted([
      {
        notes: 'read the page',
        next: { action: 'fetch', url: SEED.officialUrl, from: 'https://www.chevening.org/' },
      },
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
      {
        notes: 'read the page',
        next: { action: 'fetch', url: SEED.officialUrl, from: 'https://www.chevening.org/' },
      },
        { notes: 'a', next: { action: 'finish' }, draft: DRAFT, support: SUPPORT },
      ]),
      fetchPage: async () => PAGE,
    } as never)

    expect(result.inputTokens).toBe(20)
    expect(result.outputTokens).toBe(10)
  })

  test('a search with no fetchable official page warns', async () => {
    const result = await runResearchSession({
      ...deps(),
      complete: scripted([
        { notes: 'a', next: { action: 'search', query: 'chevening deadline' } },
        { notes: 'b', next: { action: 'finish' }, draft: DRAFT, support: SUPPORT },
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

  test('refuses to finish with an empty draft', async () => {
    const emptyDraft = { ...DRAFT, title: '', cycles: [] }
    const result = await runResearchSession({
      ...deps(),
      complete: scripted([
      {
        notes: 'read the page',
        next: { action: 'fetch', url: SEED.officialUrl, from: 'https://www.chevening.org/' },
      },
        { notes: '', next: { action: 'finish' }, draft: emptyDraft, support: [] },
      ]),
      fetchPage: async () => ({ ...PAGE, text: '' }),
    } as never)

    expect(result.status).toBe('failed')
    expect(result.draft).toBeNull()
    expect(result.error).toBe('empty draft')
  })

  test('a null draft title is refused, not thrown', async () => {
    const result = await runResearchSession({
      ...deps(),
      complete: scripted([
        {
          notes: 'read the page',
          next: { action: 'fetch', url: SEED.officialUrl, from: 'https://www.chevening.org/' },
        },
        {
          notes: '',
          next: { action: 'finish' },
          // The model can emit `"title": null`; the session must refuse it.
          draft: { ...DRAFT, title: null } as never,
          support: [],
        },
      ]),
      fetchPage: async () => PAGE,
    } as never)

    expect(result.status).toBe('failed')
    expect(result.error).toBe('empty draft')
  })
})

describe('createAgentTools', () => {
  test('turns an image page into text for the agent', async () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    const fetchImpl = vi.fn(async (input: string | URL | Request) => {
      const url = String(input)
      if (url.endsWith('/robots.txt')) {
        return new Response('User-agent: *\nAllow: /\n', {
          status: 200,
          headers: { 'content-type': 'text/plain' },
        })
      }
      return new Response(png, { status: 200, headers: { 'content-type': 'image/png' } })
    })
    const router = {
      available: () => ['gemini'] as const,
      complete: async (request: AiRequest): Promise<AiResponse> => {
        expect(request.task).toBe('extract-image')
        return {
          text: JSON.stringify({
            pageKind: 'program',
            cycles: [
              {
                label: '2027 intake',
                status: null,
                dates: { opens: null, deadline: '2027-01-15', resultsDate: null, studyStart: null },
                apply: { url: 'https://apply.chevening.org/', portalName: null, fee: null },
                evidence: [
                  {
                    field: 'deadline',
                    quote: 'Deadline: 15 January 2027',
                    sourceUrl: SEED.officialUrl,
                  },
                ],
              },
            ],
            guide: { steps: [], documents: [], tips: [], timeline: [] },
          }),
          providerId: 'gemini',
          model: 'test',
          keyLabel: 'gemini:1',
        }
      },
    }

    const base = deps()
    const tools = createAgentTools({
      config: base.config,
      store: base.store,
      fetchImpl: fetchImpl as never,
      seed: SEED,
      now: () => new Date('2026-12-01T00:00:00.000Z'),
      router: router as never,
    })

    const observation = await tools.fetch(SEED.officialUrl, 'https://www.chevening.org/')

    expect(observation.text).toContain('Deadline: 15 January 2027')
    expect(observation.text).toContain('deadline: 2027-01-15')
  })
})

describe('parseAgentTurn', () => {
  test('accepts null for a fact the page does not state', () => {
    // The system prompt says to leave an unknown fact null. A live model sent
    // exactly this shape for providerType, funding.type and tuitionCovered,
    // and a strict parser threw the whole draft away.
    const turn = parseAgentTurn(
      JSON.stringify({
        notes: 'page read',
        next: { action: 'finish' },
        draft: {
          ...DRAFT,
          providerType: null,
          funding: { ...DRAFT.funding, type: null, tuitionCovered: null },
        },
      }),
    )

    expect(turn.draft?.providerType).toBeNull()
    expect(turn.draft?.funding.type).toBeNull()
    expect(turn.draft?.funding.tuitionCovered).toBeNull()
  })

  test('keeps valid detail blocks and drops malformed ones without losing the draft', () => {
    const turn = parseAgentTurn(
      JSON.stringify({
        notes: 'page read',
        next: { action: 'finish' },
        draft: {
          ...DRAFT,
          details: [
            {
              type: 'table',
              heading: 'Selection criteria',
              columns: ['Criterion', 'Weight'],
              rows: [['Marks', '40%']],
            },
            { type: 'paragraph', text: '' },
            { type: 'invented-block', heading: 'Nope' },
            {
              type: 'bullets',
              heading: 'Fees',
              items: ['None'],
              sourceUrl: 'https://www.chevening.org/',
            },
          ],
        },
      }),
    )

    expect(turn.draft?.details).toEqual([
      {
        type: 'table',
        heading: 'Selection criteria',
        columns: ['Criterion', 'Weight'],
        rows: [['Marks', '40%']],
      },
    ])
    expect(turn.draft?.title).toBe(DRAFT.title)
  })

  test('accepts null for details without losing the draft', () => {
    const turn = parseAgentTurn(
      JSON.stringify({
        notes: 'page read',
        next: { action: 'finish' },
        draft: { ...DRAFT, details: null },
      }),
    )

    expect(turn.draft?.details).toBeUndefined()
    expect(turn.draft?.title).toBe(DRAFT.title)
  })
})