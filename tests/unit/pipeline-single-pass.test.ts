import { readFileSync } from 'node:fs'
import { describe, expect, test, vi } from 'vitest'
import { loadConfig } from '../../scripts/pipeline/config'
import { RateLimitScheduler } from '../../scripts/pipeline/scheduler'
import { createMemoryStore, emptyState } from '../../scripts/pipeline/state'
import { runSinglePass } from '../../scripts/pipeline/single-pass'
import type { Observation, ResearchSeed } from '../../scripts/pipeline/agent/types'
import type { AiRequest, AiResponse, KeyLease, Router } from '../../scripts/pipeline/types'
import type { Program } from '../../src/lib/schema'

const PAGE_URL = 'https://www.chevening.org/scholarship/pakistan/'
const PAGE_URL_2 = 'https://www.chevening.org/scholarship/pakistan/apply/'
const OFF_HOST = 'https://scholarships.example.com/chevening'

const SEED: ResearchSeed = {
  seedId: 'chevening',
  programId: 'chevening-pakistan',
  title: 'Chevening Scholarship',
  provider: 'Chevening',
  country: 'Pakistan',
  officialUrl: PAGE_URL,
  officialHosts: ['chevening.org'],
  pageUrls: [PAGE_URL],
}

const PAGE_TEXT =
  'Applications close on 15 January 2027. Apply at https://apply.chevening.org/. ' +
  'The scholarship covers tuition and a monthly stipend.'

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
  sources: [],
}

const SUPPORT = [
  {
    field: 'cycles[0].dates.deadline',
    value: '2027-01-15',
    sourceUrl: PAGE_URL,
    quote: 'Applications close on 15 January 2027.',
  },
  {
    field: 'cycles[0].apply.url',
    value: 'https://apply.chevening.org/',
    sourceUrl: PAGE_URL,
    quote: 'Apply at https://apply.chevening.org/.',
  },
]

const OK_VERDICT = { ok: true, problems: [], fixes: {} }

function page(url: string, text = PAGE_TEXT): Observation {
  return { url, finalUrl: url, status: 200, title: null, text, truncated: false, hash: 'h' }
}

function config(env: Record<string, string | undefined> = {}) {
  const loaded = loadConfig(
    {
      GEMINI_API_KEY_1: 'g1',
      GEMINI_API_KEY_2: 'g2',
      PIPELINE_ENGINE: 'single-pass',
      ...env,
    },
    '/srv/app',
  )
  loaded.promptsDir = new URL('../../pipeline/prompts', import.meta.url).pathname
  return loaded
}

function deps(overrides: Record<string, unknown> = {}) {
  const loaded = config()
  const store = createMemoryStore(emptyState())
  const scheduler = new RateLimitScheduler({ config: loaded, store })
  const router: Router = {
    available: () => ['gemini'],
    complete: async () => {
      throw new Error('the bounded adapter must not call the real router')
    },
  }
  return {
    config: loaded,
    store,
    scheduler,
    router,
    fetchImpl: (async () => new Response('', { status: 200 })) as never,
    seed: SEED,
    existing: null as Program | null,
    // A two-character answer keeps the reply recognizable in the mock.
    complete: undefined,
    fetchPage: async (url: string) => page(url),
    ...overrides,
  }
}

function turn(draft: unknown, support: unknown[] = []): unknown {
  return { notes: 'read the page', next: { action: 'finish' }, draft, support }
}

function reply(body: unknown, keyLabel = 'gemini:1'): AiResponse {
  return {
    text: typeof body === 'string' ? body : JSON.stringify(body),
    providerId: 'gemini',
    model: 'test',
    keyLabel,
    usage: { inputTokens: 10, outputTokens: 5 },
  }
}

interface Script {
  route?: unknown
  /** Whole extract turn, when a test needs custom notes/support. */
  extract?: unknown
  /** Just the draft; wrapped in a finishing turn with the fixture support. */
  draft?: unknown
  verify?: unknown
  repair?: unknown
  /** Throw on the nth matching call, 1-based. */
  failExtractAt?: number
}

function scripted(script: Script) {
  let extractCalls = 0
  const prompts: AiRequest[] = []
  const complete = vi.fn(async (request: AiRequest, _lease: KeyLease): Promise<AiResponse> => {
    prompts.push(request)
    if (request.task === 'discover') {
      if (script.route instanceof Error) throw script.route
      return reply(script.route ?? { urls: [PAGE_URL] })
    }
    if (request.task === 'verify') {
      return reply(script.verify ?? OK_VERDICT)
    }
    const isRepair = request.user.includes('repair turn')
    if (isRepair) {
      if (script.repair instanceof Error) throw script.repair
      return reply(script.repair ?? turn(DRAFT, SUPPORT))
    }
    extractCalls += 1
    if (script.failExtractAt === extractCalls) throw new Error('socket hang up')
    if (script.extract instanceof Error) throw script.extract
    return reply(script.extract ?? turn(script.draft ?? DRAFT, SUPPORT))
  })
  return { complete, prompts }
}

describe('runSinglePass', () => {
  test('reads one official page, extracts, and verifies within three calls', async () => {
    const { complete, prompts } = scripted({})
    const outcome = await runSinglePass({
      ...deps(),
      complete,
      fetchPage: async (url: string) => page(url),
    } as never)

    expect(outcome.result.status).toBe('finished')
    expect(outcome.result.draft?.cycles[0]!.dates.deadline).toBe('2027-01-15')
    expect(outcome.result.draft?.cycles[0]!.apply.url).toBe('https://apply.chevening.org/')
    expect(outcome.result.fetches).toBe(1)
    // One candidate: no route call. Extract + verify only.
    expect(outcome.result.calls).toBe(2)
    expect(outcome.result.turns).toBe(2)
    expect(prompts.map((request) => request.task)).toEqual(['extract', 'verify'])
    expect(outcome.verification?.provider).toBe('gemini')
    expect(outcome.verification?.independent).toBe(false)
    expect(outcome.verification?.warning).toBe('same-provider-key')
  })

  test('routes two candidates with one cheap call before reading', async () => {
    const seed = { ...SEED, pageUrls: [PAGE_URL_2] }
    const { complete, prompts } = scripted({ route: { urls: [PAGE_URL_2] } })
    const outcome = await runSinglePass({
      ...deps({ seed }),
      complete,
      fetchPage: async (url: string) => page(url),
    } as never)

    expect(outcome.result.status).toBe('finished')
    expect(outcome.result.calls).toBe(3)
    expect(outcome.result.turns).toBe(3)
    expect(prompts.map((request) => request.task)).toEqual(['discover', 'extract', 'verify'])
    expect(prompts[0]!.user).toContain(PAGE_URL_2)
    expect(prompts[0]!.user).not.toContain(PAGE_TEXT)
  })

  test('never reads an off-host candidate', async () => {
    const seed = { ...SEED, pageUrls: [OFF_HOST] }
    const fetchPage = vi.fn(async (url: string) => page(url))
    await runSinglePass({
      ...deps({ seed }),
      complete: scripted({}).complete,
      fetchPage,
    } as never)

    expect(fetchPage).toHaveBeenCalledTimes(1)
    expect(fetchPage).toHaveBeenCalledWith(PAGE_URL, SEED.officialUrl)
  })

  test('drops a support fact whose quote is not on the page', async () => {
    const support = [
      ...SUPPORT,
      {
        field: 'title',
        value: 'Chevening',
        sourceUrl: PAGE_URL,
        quote: 'This sentence is not on the page.',
      },
    ]
    const outcome = await runSinglePass({
      ...deps(),
      complete: scripted({ extract: turn(DRAFT, support) }).complete,
    } as never)

    expect(outcome.result.status).toBe('finished')
    expect(outcome.result.quoteDrops).toBe(1)
    expect(outcome.result.support).toHaveLength(SUPPORT.length)
  })

  test('retries a failed extract once and still verifies inside four calls', async () => {
    const seed = { ...SEED, pageUrls: [PAGE_URL_2] }
    const outcome = await runSinglePass({
      ...deps({ seed }),
      complete: scripted({ failExtractAt: 1 }).complete,
    } as never)

    expect(outcome.result.status).toBe('finished')
    expect(outcome.result.calls).toBe(4)
    expect(outcome.result.turns).toBe(3)
    expect(outcome.result.warnings.join(' ')).toContain('socket hang up')
    expect(outcome.verification).not.toBeNull()
  })

  test('repairs a rejected field only when a page quote supports it', async () => {
    const seed = { ...SEED, pageUrls: [PAGE_URL_2] }
    const verdict = {
      ok: false,
      problems: [{ field: 'cycles[0].dates.deadline', problem: 'the page says 20 January' }],
      fixes: {},
    }
    const repaired = {
      ...DRAFT,
      cycles: [
        {
          ...DRAFT.cycles[0]!,
          dates: { ...DRAFT.cycles[0]!.dates, deadline: '2027-01-20' },
        },
      ],
    }
    const repairSupport = [
      {
        field: 'cycles[0].dates.deadline',
        value: '2027-01-20',
        sourceUrl: PAGE_URL,
        quote: 'Applications close on 20 January 2027.',
      },
    ]
    const text = `${PAGE_TEXT} A second notice says applications close on 20 January 2027.`
    const { complete, prompts } = scripted({
      verify: verdict,
      repair: turn(repaired, repairSupport),
    })
    const outcome = await runSinglePass({
      ...deps({ seed }),
      complete,
      fetchPage: async (url: string) => page(url, text),
    } as never)

    expect(outcome.result.status).toBe('finished')
    expect(outcome.result.calls).toBe(4)
    expect(prompts.map((request) => request.task)).toEqual([
      'discover',
      'extract',
      'verify',
      'extract',
    ])
    expect(prompts[3]!.user).toContain('repair turn')
    expect(outcome.result.draft?.cycles[0]!.dates.deadline).toBe('2027-01-20')
    expect(outcome.verification?.passedFields).toContain('cycles[0].dates.deadline')
    expect(outcome.result.warnings.join(' ')).toContain('repair: re-quoted 1 rejected field')
  })

  test('does not repair a rejected field whose repair quote is unsupported', async () => {
    const seed = { ...SEED, pageUrls: [PAGE_URL_2] }
    const verdict = {
      ok: false,
      problems: [{ field: 'cycles[0].dates.deadline', problem: 'wrong date' }],
      fixes: {},
    }
    const repaired = {
      ...DRAFT,
      cycles: [
        {
          ...DRAFT.cycles[0]!,
          dates: { ...DRAFT.cycles[0]!.dates, deadline: '2027-03-09' },
        },
      ],
    }
    const outcome = await runSinglePass({
      ...deps({ seed }),
      complete: scripted({ verify: verdict, repair: turn(repaired) }).complete,
    } as never)

    expect(outcome.result.draft?.cycles[0]!.dates.deadline).toBe('2027-01-15')
    expect(outcome.verification?.passedFields).not.toContain('cycles[0].dates.deadline')
  })

  test('spends the last call on verification, not on a repair', async () => {
    const seed = { ...SEED, pageUrls: [PAGE_URL_2] }
    const verdict = {
      ok: false,
      problems: [{ field: 'cycles[0].dates.deadline', problem: 'wrong date' }],
      fixes: {},
    }
    const { complete, prompts } = scripted({
      route: new Error('route down'),
      failExtractAt: 1,
      verify: verdict,
    })
    const outcome = await runSinglePass({
      ...deps({ seed }),
      complete,
    } as never)

    expect(outcome.result.status).toBe('finished')
    expect(outcome.result.calls).toBe(4)
    expect(prompts.filter((request) => request.user.includes('repair turn'))).toHaveLength(0)
  })

  test('fails the seed when no official page can be read', async () => {
    const outcome = await runSinglePass({
      ...deps(),
      complete: scripted({}).complete,
      fetchPage: async (url: string) => {
        throw new Error(`HTTP 500 for ${url}`)
      },
    } as never)

    expect(outcome.result.status).toBe('blocked')
    expect(outcome.result.error).toBe('no page read')
    expect(outcome.verification).toBeNull()
    expect(outcome.result.warnings.join(' ')).toContain('HTTP 500')
  })

  test('keeps a deadline at the end of a long page', async () => {
    const filler = 'Lorem ipsum dolor sit amet, consectetur adipiscing elit. '.repeat(400)
    const longText = `${filler}\nApplications close on 15 January 2027. Apply at https://apply.chevening.org/.\n`
    const outcome = await runSinglePass({
      ...deps(),
      complete: scripted({}).complete,
      fetchPage: async (url: string) => page(url, longText),
    } as never)

    expect(outcome.result.status).toBe('finished')
    expect(outcome.result.pack?.deadlineFirst).toBe(true)
    expect(outcome.result.draft?.cycles[0]!.dates.deadline).toBe('2027-01-15')
  })

  test('a null draft title fails as an empty draft instead of throwing', async () => {
    const outcome = await runSinglePass({
      ...deps(),
      complete: scripted({ draft: { ...DRAFT, title: null } }).complete,
    } as never)

    expect(outcome.result.status).toBe('failed')
    expect(outcome.result.error).toBe('empty draft')
    // A TypeError would be swallowed by the extract retry and surface as an
    // "unparsed" warning. A guarded null is a normal empty draft.
    expect(outcome.result.warnings.join(' ')).not.toContain('unparsed')
  })

  test('reads a known site with the scraper and calls only the verifier', async () => {
    const fixture = readFileSync(
      new URL('../fixtures/scrapers/chevening/pakistan.txt', import.meta.url),
      'utf8',
    )
    const { complete, prompts } = scripted({})
    const outcome = await runSinglePass({
      ...deps(),
      complete,
      fetchPage: async (url: string) => page(url, fixture),
    } as never)

    expect(outcome.result.status).toBe('finished')
    // One candidate, so no route call; the scraper replaces extract and repair.
    expect(outcome.result.calls).toBe(1)
    expect(outcome.result.turns).toBe(1)
    expect(prompts.map((request) => request.task)).toEqual(['verify'])
    expect(outcome.result.provider).toBeNull()
    expect(outcome.result.notes).toMatch(/Direct read/)
    expect(outcome.result.draft?.cycles[0]!.status).toBe('closed')
    expect(outcome.result.draft?.cycles[0]!.label).toBe('2027-2028')
    expect(outcome.result.draft?.cycles[0]!.apply.url).toBeNull()
    expect(outcome.verification?.independent).toBe(true)
    expect(outcome.verification?.warning).toBeNull()
    expect(
      outcome.result.support.some((fact) => fact.field === 'cycles[0].status'),
    ).toBe(true)
  })

  test('does not repair a rejected field on a scraper draft', async () => {
    const fixture = readFileSync(
      new URL('../fixtures/scrapers/chevening/pakistan.txt', import.meta.url),
      'utf8',
    )
    const verdict = {
      ok: false,
      problems: [{ field: 'cycles[0].status', problem: 'the page says closed' }],
      fixes: {},
    }
    const { complete, prompts } = scripted({ verify: verdict })
    const outcome = await runSinglePass({
      ...deps(),
      complete,
      fetchPage: async (url: string) => page(url, fixture),
    } as never)

    expect(outcome.result.status).toBe('finished')
    expect(outcome.result.calls).toBe(1)
    expect(prompts.map((request) => request.task)).toEqual(['verify'])
    expect(prompts.some((request) => request.user.includes('repair turn'))).toBe(false)
    expect(outcome.result.draft?.cycles[0]!.status).toBe('closed')
  })

  test('PIPELINE_SCRAPERS=off sends a known site to the extraction model', async () => {
    const fixture = readFileSync(
      new URL('../fixtures/scrapers/chevening/pakistan.txt', import.meta.url),
      'utf8',
    )
    const { complete, prompts } = scripted({})
    const outcome = await runSinglePass({
      ...deps({ config: config({ PIPELINE_SCRAPERS: 'off' }) }),
      complete,
      fetchPage: async (url: string) => page(url, fixture),
    } as never)

    expect(outcome.result.status).toBe('finished')
    expect(outcome.result.calls).toBe(2)
    expect(prompts.map((request) => request.task)).toEqual(['extract', 'verify'])
    expect(outcome.result.provider).toBe('gemini')
    expect(outcome.result.notes).toBe('read the page')
    expect(outcome.result.draft?.title).toBe('Chevening Scholarship')
  })
})
