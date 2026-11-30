import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { expect, test, vi } from 'vitest'
import type { Program } from '../../src/lib/schema'
import { loadConfig } from '../../scripts/pipeline/config'
import type { FetchLike } from '../../scripts/pipeline/http'
import { parseArgs } from '../../scripts/pipeline/main'
import { renderSummary } from '../../scripts/pipeline/report'
import { ProvidersExhaustedError } from '../../scripts/pipeline/router'
import { runPipeline, type RunOptions, type RunResult } from '../../scripts/pipeline/run'
import {
  createFileStore,
  createMemoryStore,
  emptyState,
  itemKey,
  recordProviderCall,
} from '../../scripts/pipeline/state'
import type {
  AiRequest,
  Extraction,
  PipelineConfig,
  ProviderId,
  Router,
  SourceConfig,
} from '../../scripts/pipeline/types'

const NOW = new Date('2026-11-27T06:00:00.000Z')
const LATER = new Date('2026-11-28T06:00:00.000Z')
const PAGE_URL = 'https://example.org/scholarships/'
const APPLY_URL = 'https://example.org/apply/'
const DEADLINE = '2027-12-01'
const KEY = itemKey('example', PAGE_URL)
const DISCOVERY_INDEX_URL = 'https://example.org/discover/'
const DISCOVERY_PAGE_URL = 'https://example.org/scholarships/new-program/'

const LONG_BODY = 'The scholarship covers tuition, a monthly stipend, and travel. '.repeat(12)
const PAGE_HTML = `<!doctype html><html><body>
<h1>Example Scholarship 2027/28</h1>
<p>Applications open on 1 August 2027 and close on 1 December 2027.</p>
<p>Apply at https://example.org/apply/ before the deadline.</p>
<p>${LONG_BODY}</p>
</body></html>`

function extractionFixture(): Extraction {
  return {
    pageKind: 'program',
    cycles: [
      {
        label: '2027/28 intake',
        status: null,
        dates: {
          opens: '2027-08-01',
          deadline: DEADLINE,
          resultsDate: null,
          studyStart: null,
        },
        apply: { url: APPLY_URL, portalName: 'Example portal', fee: null },
        evidence: [
          {
            field: 'opens',
            quote: 'Applications open on 1 August 2027',
            sourceUrl: PAGE_URL,
          },
          {
            field: 'deadline',
            quote: 'close on 1 December 2027',
            sourceUrl: PAGE_URL,
          },
          {
            field: 'applyUrl',
            quote: 'Apply at https://example.org/apply/',
            sourceUrl: PAGE_URL,
          },
        ],
      },
    ],
    guide: null,
  }
}

function programJson(id: string, pageUrl = PAGE_URL): Program {
  return {
    programId: id,
    title: `Program ${id}`,
    provider: 'Example Provider',
    providerType: 'gov',
    country: 'Pakistan',
    officialUrl: 'https://example.org/',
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
      type: 'fully-funded',
      tuitionCovered: true,
      monthlyStipend: null,
      currency: null,
      otherBenefits: [],
    },
    guide: { steps: [], documents: [], tips: [], timeline: [] },
    cycles: [
      {
        cycleId: '2027',
        label: '2027/28 intake',
        dates: {
          opens: '2027-08-01',
          deadline: '2027-11-03',
          resultsDate: null,
          studyStart: null,
        },
        status: 'upcoming',
        apply: { url: null, portalName: null, fee: null },
        verification: {
          deadline: 'provisional',
          applyUrl: 'unverified',
          funding: 'unverified',
          eligibility: 'unverified',
        },
        sources: [{ url: pageUrl, type: 'official-page', lastVerified: '2026-11-20' }],
        evidence: [],
        confidence: 0,
      },
    ],
    firstSeen: '2026-11-18T00:00:00.000Z',
    lastUpdated: '2026-11-20T00:00:00.000Z',
  }
}

function source(overrides: Partial<SourceConfig> = {}): SourceConfig {
  return {
    sourceId: 'example',
    programId: 'example-program',
    provider: 'Example Provider',
    officialHosts: ['example.org'],
    pageUrls: [PAGE_URL],
    indexUrls: [],
    discovery: false,
    archived: false,
    mode: 'extract',
    ...overrides,
  }
}

interface Fixture {
  root: string
  config: PipelineConfig
  dataDir: string
  statePath: string
  runStatusPath: string
  reportsDir: string
}

function fixture(
  sources: SourceConfig[] = [source()],
  programs: Program[] = [programJson('example-program')],
): Fixture {
  const root = mkdtempSync(path.join(tmpdir(), 'pipeline-run-'))
  const dataDir = path.join(root, 'src/data/programs')
  const promptsDir = path.join(root, 'pipeline/prompts')
  mkdirSync(dataDir, { recursive: true })
  mkdirSync(promptsDir, { recursive: true })

  for (const program of programs) {
    writeFileSync(path.join(dataDir, `${program.programId}.json`), JSON.stringify(program, null, 2))
  }
  writeFileSync(path.join(root, 'pipeline/sources.json'), JSON.stringify(sources, null, 2))
  for (const prompt of ['extract.md', 'repair.md', 'verify.md', 'verify-batch.md', 'discover.md', 'discover-gaps.md', 'extract-image.md', 'verify-image.md']) {
    copyFileSync(path.resolve('pipeline/prompts', prompt), path.join(promptsDir, prompt))
  }

  const runStatusPath = path.join(root, 'src/data/run-status.json')
  writeFileSync(runStatusPath, JSON.stringify({ mode: 'sample', lastSuccessfulRun: null }))

  const config = loadConfig({ GEMINI_API_KEY: 'g', GROQ_API_KEY: 'q' }, root)
  return { root, config, dataDir, statePath: config.statePath, runStatusPath, reportsDir: config.reportsDir }
}

function fakeFetch(
  html = PAGE_HTML,
  options: { status?: number } = {},
): FetchLike {
  return vi.fn(async (url: string) => {
    if (url.endsWith('/robots.txt')) {
      return new Response('User-agent: *\nAllow: /\n', {
        status: 200,
        headers: { 'content-type': 'text/plain' },
      })
    }
    if (options.status !== undefined && options.status >= 400) {
      return new Response('error', {
        status: options.status,
        headers: { 'content-type': 'text/html' },
      })
    }
    return new Response(html, {
      status: 200,
      headers: { 'content-type': 'text/html' },
    })
  })
}

interface FakeRouter {
  router: Router
  complete: ReturnType<typeof vi.fn>
}

interface FakeExtractResponse {
  text: string
  providerId?: ProviderId
}

function fakeRouter(
  options: {
    extraction?: Extraction
    extractResponses?: FakeExtractResponse[]
    fail?: Error
    verify?: 'verified' | 'provisional'
    discoveryPageUrl?: string
  } = {},
): FakeRouter {
  const extraction = options.extraction ?? extractionFixture()
  const discoveryPageUrl = options.discoveryPageUrl ?? PAGE_URL
  let extractIndex = 0

  const complete = vi.fn(async (request: AiRequest, _options?: { exclude?: ProviderId[] }) => {
    if (request.task === 'extract' || request.task === 'extract-long') {
      if (options.fail) throw options.fail
      const queue = options.extractResponses
      const queued = queue && queue.length > 0 ? queue[Math.min(extractIndex, queue.length - 1)] : undefined
      extractIndex += 1
      if (queued) {
        return { text: queued.text, providerId: queued.providerId ?? 'groq', model: 'test-model' }
      }
      return { text: JSON.stringify(extraction), providerId: 'groq', model: 'test-model' }
    }

    if (request.task === 'discover') {
      if (request.system.includes('propose')) {
        return {
          text: JSON.stringify({ queries: [] }),
          providerId: 'groq',
          model: 'test-model',
        }
      }

      const urls = [...request.user.matchAll(/^URL: (.+)$/gm)].map((match) => match[1]!.trim())
      const pages = urls.map((url) => ({
        url,
        isScholarship: url === discoveryPageUrl,
        title: url === discoveryPageUrl ? 'Example Scholarship 2027' : null,
        provider: url === discoveryPageUrl ? 'Example Provider' : null,
        country: url === discoveryPageUrl ? 'Pakistan' : null,
        deadline: url === discoveryPageUrl ? DEADLINE : null,
        applyUrl: url === discoveryPageUrl ? APPLY_URL : null,
        evidence:
          url === discoveryPageUrl
            ? [
                { field: 'title', quote: 'Example Scholarship 2027', sourceUrl: url },
                { field: 'deadline', quote: 'close on 1 December 2027', sourceUrl: url },
                { field: 'applyUrl', quote: 'Apply at https://example.org/apply/', sourceUrl: url },
              ]
            : [],
      }))

      return {
        text: JSON.stringify({ pages }),
        providerId: 'groq',
        model: 'test-model',
      }
    }

    if (request.task === 'verify' && request.system.includes('batch')) {
      const ids = [...request.user.matchAll(/"id":\s*"([^"]+)"/g)].map((match) => match[1]!)
      return {
        text: JSON.stringify({
          results: ids.map((id) => ({
            id,
            agreed: options.verify !== 'provisional',
            quote: id.startsWith('applyUrl')
              ? 'Apply at https://example.org/apply/'
              : 'close on 1 December 2027',
            reason: options.verify === 'provisional' ? 'not supported' : 'supported',
          })),
        }),
        providerId: 'gemini',
        model: 'test-model',
      }
    }

    if (options.verify === 'provisional') {
      return {
        text: JSON.stringify({ agreed: false, quote: null, reason: 'not supported' }),
        providerId: 'gemini',
        model: 'test-model',
      }
    }

    const field = /Field: (\w+)/.exec(request.user)?.[1] ?? 'deadline'
    const quotes: Record<string, string> = {
      opens: 'Applications open on 1 August 2027',
      deadline: 'close on 1 December 2027',
      applyUrl: 'Apply at https://example.org/apply/',
    }

    return {
      text: JSON.stringify({ agreed: true, quote: quotes[field], reason: 'supported' }),
      providerId: 'gemini',
      model: 'test-model',
    }
  })

  return {
    router: { available: () => ['gemini'], complete: complete as unknown as Router['complete'] },
    complete,
  }
}

async function run(f: Fixture, options: Partial<RunOptions> = {}): Promise<RunResult> {
  const {
    store = createMemoryStore(),
    router = fakeRouter().router,
    fetchImpl = fakeFetch(),
    now = NOW,
    dryRun = false,
    maxItems = 20,
    allowLive = true,
    sourceId,
    discovery,
  } = options

  return runPipeline({
    config: f.config,
    router,
    store,
    fetchImpl,
    now,
    dryRun,
    maxItems,
    allowLive,
    sourceId,
    discovery,
    sleep: async () => {},
  })
}

function readProgram(f: Fixture, id = 'example-program'): Program {
  return JSON.parse(readFileSync(path.join(f.dataDir, `${id}.json`), 'utf8')) as Program
}

function readRunStatus(f: Fixture): { mode: string; lastSuccessfulRun: string | null } {
  return JSON.parse(readFileSync(f.runStatusPath, 'utf8'))
}

test('a successful item publishes the program and goes live', async () => {
  const f = fixture()
  const store = createMemoryStore()
  const fake = fakeRouter()

  const result = await run(f, { store, router: fake.router })

  expect(result.summary.status).toBe('complete')
  expect(result.summary.published).toEqual(['example-program'])
  expect(store.get().run?.items[KEY]?.state).toBe('published')

  const program = readProgram(f)
  expect(program.cycles[0]!.dates.deadline).toBe(DEADLINE)
  expect(program.cycles[0]!.verification.deadline).toBe('verified')
  expect(program.cycles[0]!.apply.url).toBe(APPLY_URL)
  expect(program.cycles[0]!.verification.applyUrl).toBe('verified')
  expect(readRunStatus(f).mode).toBe('live')
})

test('warns when the only configured provider extracted the page', async () => {
  const f = fixture()
  const fake = fakeRouter()
  const router: Router = {
    ...fake.router,
    available: (task, exclude = []) =>
      task === 'verify' && exclude.includes('groq') ? [] : ['groq'],
  }

  const result = await run(f, { router })

  expect(result.summary.published).toEqual(['example-program'])
  expect(result.report.warnings).toEqual([
    'No independent verifier for example-program: the extraction used groq. Deadlines and apply links stay provisional.',
  ])
  expect(result.summary.warnings).toEqual(result.report.warnings)
  expect(readProgram(f).cycles[0]!.verification.deadline).toBe('provisional')
})

test('reports the verifier reason when a fact stays provisional', async () => {
  const f = fixture()
  const fake = fakeRouter({ verify: 'provisional' })

  const result = await run(f, { router: fake.router })

  expect(result.summary.published).toEqual(['example-program'])
  expect(result.report.warnings).toEqual(['example-program: not supported'])
  expect(readProgram(f).cycles[0]!.verification.deadline).toBe('provisional')
})

test('a schema violation is repaired once and then published', async () => {
  const f = fixture()
  const store = createMemoryStore()
  const bad = { ...extractionFixture(), sourceUrl: PAGE_URL, evidence: [] }
  const fake = fakeRouter({
    extractResponses: [
      { text: JSON.stringify(bad), providerId: 'groq' },
      { text: JSON.stringify(extractionFixture()), providerId: 'gemini' },
    ],
  })

  const result = await run(f, { store, router: fake.router })

  expect(result.summary.status).toBe('complete')
  expect(result.summary.published).toEqual(['example-program'])

  const extractCalls = fake.complete.mock.calls.filter(
    ([request]) => request.task === 'extract' || request.task === 'extract-long',
  )
  expect(extractCalls).toHaveLength(2)
  const repairRequest = extractCalls[1]![0] as AiRequest
  expect(repairRequest.user).toContain('unrecognized_keys')
  expect(repairRequest.user).toContain('sourceUrl')

  const verifyCalls = fake.complete.mock.calls.filter(([request]) => request.task === 'verify')
  expect(verifyCalls.length).toBeGreaterThan(0)
  expect(verifyCalls[0]![1]).toEqual({ exclude: ['groq', 'gemini'] })
})

test('a quote that is not verbatim is repaired once and then published', async () => {
  const f = fixture()
  const store = createMemoryStore()
  const bad = extractionFixture()
  bad.guide = { steps: [], documents: ['Application form'], tips: [], timeline: [] }
  bad.cycles[0]!.evidence.push({
    field: 'guide.documents',
    quote: 'An application package includes: An application form, ...',
    sourceUrl: PAGE_URL,
  })

  const good = extractionFixture()
  good.guide = { steps: [], documents: ['Application form'], tips: [], timeline: [] }
  good.cycles[0]!.evidence.push({
    field: 'guide.documents',
    quote: 'Applications open on 1 August 2027',
    sourceUrl: PAGE_URL,
  })

  const fake = fakeRouter({
    extractResponses: [
      { text: JSON.stringify(bad), providerId: 'groq' },
      { text: JSON.stringify(good), providerId: 'groq' },
    ],
  })

  const result = await run(f, { store, router: fake.router })

  expect(result.summary.published).toEqual(['example-program'])

  const extractCalls = fake.complete.mock.calls.filter(
    ([request]) => request.task === 'extract' || request.task === 'extract-long',
  )
  expect(extractCalls).toHaveLength(2)
  const repairRequest = extractCalls[1]![0] as AiRequest
  expect(repairRequest.user).toContain('not in the page text')
  expect(repairRequest.user).toContain('...')
})

test('a failed repair leaves the item failed without looping', async () => {
  const f = fixture()
  const store = createMemoryStore()
  const bad = extractionFixture()
  bad.cycles[0]!.evidence = bad.cycles[0]!.evidence.filter((item) => item.field !== 'deadline')
  const fake = fakeRouter({
    extractResponses: [
      { text: JSON.stringify(bad), providerId: 'groq' },
      { text: JSON.stringify(bad), providerId: 'groq' },
    ],
  })

  const result = await run(f, { store, router: fake.router })

  expect(result.summary.published).toEqual([])
  expect(result.summary.failed).toEqual([KEY])
  expect(store.get().run?.items[KEY]?.state).toBe('failed')
  expect(store.get().run?.items[KEY]?.lastError).toMatch(/still invalid after one repair/)

  const extractCalls = fake.complete.mock.calls.filter(
    ([request]) => request.task === 'extract' || request.task === 'extract-long',
  )
  expect(extractCalls).toHaveLength(2)
})

test('item checkpoints preserve per-key call records written by the router', async () => {
  const f = fixture()
  const store = createMemoryStore()
  const fake = fakeRouter()
  let calls = 0
  const complete = vi.fn(async (request: AiRequest) => {
    const response = await fake.router.complete(request)
    calls += 1
    // The real router records usage directly in the shared store.
    store.set(recordProviderCall(store.get(), 'groq', '2026-11-27', 'groq:1'))
    return response
  })
  const router: Router = {
    available: () => ['gemini'],
    complete: complete as unknown as Router['complete'],
  }

  await run(f, { store, router })

  expect(calls).toBeGreaterThan(1)
  expect(store.get().providers.groq?.keys?.['groq:1']?.callsByDay['2026-11-27']).toBe(calls)
})

test('an unchanged run skips extraction and refreshes lastSuccessfulRun', async () => {
  const f = fixture()
  const store = createMemoryStore()
  await run(f, { store })

  const second = fakeRouter()
  const result = await run(f, { store, router: second.router, now: LATER })

  expect(second.complete).not.toHaveBeenCalled()
  expect(result.summary.status).toBe('complete')
  expect(result.summary.unchanged).toEqual(['example-program'])
  expect(readRunStatus(f)).toEqual({ mode: 'live', lastSuccessfulRun: LATER.toISOString() })
})

test('a provider pause still checks monitor sources first', async () => {
  const f = fixture([
    source(),
    source({
      sourceId: 'watch',
      programId: 'example-program',
      pageUrls: ['https://example.org/watch/'],
      mode: 'monitor',
    }),
  ])
  const store = createMemoryStore()

  const result = await run(f, {
    store,
    router: fakeRouter({ fail: new ProvidersExhaustedError('no provider') }).router,
  })

  expect(result.summary.status).toBe('paused')
  expect(store.get().pages[itemKey('watch', 'https://example.org/watch/')]).toBeDefined()
})

test('a monitor source records a change for review without extracting', async () => {
  const f = fixture([source({ mode: 'monitor' })])
  const store = createMemoryStore()
  const first = fakeRouter()

  const initial = await run(f, { store, router: first.router })

  expect(first.complete).not.toHaveBeenCalled()
  expect(initial.summary.status).toBe('complete')
  expect(initial.summary.review).toEqual([])
  expect(initial.summary.unchanged).toEqual(['example-program'])
  expect(readProgram(f).cycles[0]!.dates.deadline).toBe('2027-11-03')

  const changed = PAGE_HTML.replace('Example Scholarship 2027/28', 'Example Scholarship 2028/29')
  const second = fakeRouter()
  const result = await run(f, {
    store,
    router: second.router,
    fetchImpl: fakeFetch(changed),
    now: LATER,
  })

  expect(second.complete).not.toHaveBeenCalled()
  expect(result.summary.status).toBe('complete')
  expect(result.summary.review).toEqual([PAGE_URL])
  expect(result.report.review[0]).toMatchObject({ sourceId: 'example', url: PAGE_URL })
  expect(readProgram(f).cycles[0]!.dates.deadline).toBe('2027-11-03')
})

test('a failed item does not stop a good source but blocks live mode', async () => {
  const good = source()
  const bad = source({
    sourceId: 'bad',
    programId: 'bad-program',
    pageUrls: ['https://example.org/bad/'],
  })
  const f = fixture(
    [good, bad],
    [programJson('example-program'), programJson('bad-program', 'https://example.org/bad/')],
  )

  const fetchImpl = vi.fn<FetchLike>(async (url) => {
    if (url.endsWith('/robots.txt')) {
      return new Response('User-agent: *\nAllow: /\n', {
        status: 200,
        headers: { 'content-type': 'text/plain' },
      })
    }
    if (url.includes('/bad/')) {
      return new Response('nope', { status: 500, headers: { 'content-type': 'text/html' } })
    }
    return new Response(PAGE_HTML, { status: 200, headers: { 'content-type': 'text/html' } })
  })

  const result = await run(f, { fetchImpl })

  expect(result.summary.published).toEqual(['example-program'])
  expect(result.summary.failed).toEqual(['bad::https://example.org/bad/'])
  expect(result.report.sources.example?.published).toBe(1)
  expect(result.report.sources.bad?.failed).toBe(1)
  expect(readRunStatus(f).mode).toBe('sample')
})

test('dryRun writes no program, state, or run-status', async () => {
  const f = fixture()
  const programPath = path.join(f.dataDir, 'example-program.json')
  const originalProgram = readFileSync(programPath, 'utf8')
  const originalStatus = readFileSync(f.runStatusPath, 'utf8')

  const result = await run(f, { store: createFileStore(f.statePath), dryRun: true })

  expect(result.summary.published).toEqual(['example-program'])
  expect(readFileSync(programPath, 'utf8')).toBe(originalProgram)
  expect(readFileSync(f.runStatusPath, 'utf8')).toBe(originalStatus)
  expect(existsSync(f.statePath)).toBe(false)
  expect(existsSync(f.reportsDir)).toBe(false)
})

test('dryRun reports provider calls recorded in the shared store', async () => {
  const f = fixture()
  const store = createMemoryStore()
  const fake = fakeRouter()
  const complete = vi.fn(async (request: AiRequest) => {
    const response = await fake.router.complete(request)
    store.set(recordProviderCall(store.get(), 'groq', '2026-11-27', 'groq:1'))
    return response
  })

  const result = await run(f, {
    store,
    router: { available: fake.router.available, complete },
    dryRun: true,
  })

  expect(result.report.providers.groq?.calls).toBeGreaterThan(0)
  expect(store.get().providers.groq?.callsByDay['2026-11-27']).toBeGreaterThan(0)
})

test('provider exhaustion pauses the run and the next run resumes', async () => {
  const f = fixture()
  const store = createMemoryStore()

  const exhausted = fakeRouter({ fail: new ProvidersExhaustedError('quota exhausted') })
  const first = await run(f, { store, router: exhausted.router })

  expect(first.summary.status).toBe('paused')
  expect(store.get().run?.status).toBe('paused')
  expect(store.get().run?.items[KEY]?.state).toBe('pending')
  expect(readRunStatus(f).mode).toBe('sample')
  expect(exhausted.complete).toHaveBeenCalledTimes(1)

  const second = await run(f, {
    store,
    router: fakeRouter().router,
    now: new Date('2026-11-27T07:00:00.000Z'),
  })

  expect(second.summary.status).toBe('complete')
  expect(second.summary.published).toEqual(['example-program'])
  expect(readProgram(f).cycles[0]!.dates.deadline).toBe(DEADLINE)
  expect(readRunStatus(f).mode).toBe('live')
})

test('an invalid extraction is retried until the item is dead', async () => {
  const f = fixture()
  const store = createMemoryStore()

  const bad = extractionFixture()
  bad.cycles[0]!.evidence = bad.cycles[0]!.evidence.filter((item) => item.field !== 'deadline')
  const fake = fakeRouter({ extraction: bad })

  for (let attempt = 0; attempt < 3; attempt += 1) {
    await run(f, {
      store,
      router: fake.router,
      now: new Date(NOW.getTime() + attempt * 86_400_000),
    })
  }

  const item = store.get().run?.items[KEY]
  expect(item?.state).toBe('dead')
  expect(item?.attempts).toBe(3)
})

test('an archived source is skipped', async () => {
  const archived = source({
    sourceId: 'old',
    programId: 'old-program',
    pageUrls: ['https://example.org/old/'],
    archived: true,
  })
  const f = fixture(
    [source(), archived],
    [programJson('example-program'), programJson('old-program', 'https://example.org/old/')],
  )
  const fetchImpl = fakeFetch()

  const result = await run(f, { fetchImpl })

  expect(result.summary.published).toEqual(['example-program'])
  expect(result.report.skipped).toEqual([])
  expect(result.summary.unhealthy).toEqual([])
  expect(readProgram(f, 'old-program').cycles[0]!.dates.deadline).toBe('2027-11-03')
  expect(fetchImpl).not.toHaveBeenCalledWith(
    'https://example.org/old/',
    expect.anything(),
  )
})

test('a short page is suspicious and keeps the last good data', async () => {
  const f = fixture()
  const store = createMemoryStore()
  await run(f, { store })
  const goodDeadline = readProgram(f).cycles[0]!.dates.deadline

  const result = await run(f, {
    store,
    fetchImpl: fakeFetch('<html><body><p>Too short.</p></body></html>'),
    now: LATER,
  })

  expect(result.summary.published).toEqual([])
  expect(result.summary.failed).toEqual([KEY])
  expect(readProgram(f).cycles[0]!.dates.deadline).toBe(goodDeadline)
  expect(store.get().sources.example?.failures).toBe(1)
  expect(store.get().pages[KEY]?.textLength).toBeGreaterThan(400)
})

test('a 403 is reported as a possible cloud-IP block', async () => {
  const f = fixture()

  const result = await run(f, { fetchImpl: fakeFetch('', { status: 403 }) })

  expect(result.summary.failed).toEqual([KEY])
  expect(result.report.warnings).toContain(
    'example: HTTP 403. The site may block cloud IPs; the source will retry after its cooldown.',
  )
})

test('five consecutive fetch failures retire a source and block live mode', async () => {
  const f = fixture([source()])
  const store = createMemoryStore()
  const failingFetch = fakeFetch('', { status: 500 })

  for (let attempt = 0; attempt < 5; attempt += 1) {
    await run(f, {
      store,
      fetchImpl: failingFetch,
      now: new Date(NOW.getTime() + attempt * 86_400_000),
    })
  }

  expect(store.get().sources.example?.failures).toBe(5)
  expect(store.get().sources.example?.retired).toBe(true)
  expect(readRunStatus(f).mode).toBe('sample')

  const second = await run(f, { store, fetchImpl: fakeFetch(), now: LATER })

  expect(second.summary.unhealthy).toEqual(['example'])
  expect(second.summary.checked).toBe(0)
  expect(readRunStatus(f).mode).toBe('sample')
})

test('a permanent 404 dead-letters the item after the attempt budget', async () => {
  const f = fixture()
  const store = createMemoryStore()
  const missing = fakeFetch('', { status: 404 })
  const day = (n: number) => new Date(NOW.getTime() + n * 86_400_000)

  await run(f, { store, fetchImpl: missing, now: day(0) })
  await run(f, { store, fetchImpl: missing, now: day(1) })
  await run(f, { store, fetchImpl: missing, now: day(2) })

  expect(store.get().run?.items[KEY]?.state).toBe('dead')

  // A dead item is never fetched again.
  const fourth = await run(f, { store, fetchImpl: fakeFetch(), now: day(3) })
  expect(fourth.summary.checked).toBe(0)
  expect(fourth.summary.failed).toEqual([])
})

test('a source inside its backoff window is skipped', async () => {
  const f = fixture()
  const store = createMemoryStore()
  store.set({
    ...emptyState(),
    sources: {
      example: {
        lastFetchedAt: '2026-11-27T00:00:00.000Z',
        failures: 1,
        retired: false,
        nextEligibleAt: '2026-11-27T07:00:00.000Z',
      },
    },
  })
  const fetchImpl = fakeFetch()

  const result = await run(f, { store, fetchImpl })

  expect(result.summary.unhealthy).toEqual(['example'])
  expect(result.summary.checked).toBe(0)
  expect(fetchImpl).not.toHaveBeenCalled()
  expect(readRunStatus(f).mode).toBe('sample')
})

test('the report is written and the summary counts both outcomes', async () => {
  const bad = source({
    sourceId: 'bad',
    programId: 'bad-program',
    pageUrls: ['https://example.org/bad/'],
  })
  const f = fixture(
    [source(), bad],
    [programJson('example-program'), programJson('bad-program', 'https://example.org/bad/')],
  )

  const result = await run(f)

  const reportPath = path.join(f.reportsDir, `${result.summary.runId}.json`)
  expect(existsSync(reportPath)).toBe(true)

  const report = JSON.parse(readFileSync(reportPath, 'utf8'))
  expect(report.published).toEqual(['example-program'])
  expect(report.failed).toHaveLength(1)
  expect(report.checked).toBe(2)

  const markdown = renderSummary(result.report)
  expect(markdown).toContain('Published: 1')
  expect(markdown).toContain('Failed: 1')
})

test('discovery queues a candidate without touching published programs', async () => {
  const discoverySource = source({
    sourceId: 'discovery',
    programId: null,
    pageUrls: [DISCOVERY_INDEX_URL],
    indexUrls: [DISCOVERY_INDEX_URL],
    discovery: true,
  })
  const f = fixture([discoverySource], [programJson('example-program')])
  const programBefore = readFileSync(path.join(f.dataDir, 'example-program.json'), 'utf8')

  const fetchImpl = vi.fn<FetchLike>(async (url) => {
    if (url.endsWith('/robots.txt')) {
      return new Response('User-agent: *\nAllow: /\n', {
        status: 200,
        headers: { 'content-type': 'text/plain' },
      })
    }
    if (url === 'https://example.org/sitemap.xml') {
      return new Response(`<urlset><url><loc>${DISCOVERY_PAGE_URL}</loc></url></urlset>`, {
        status: 200,
        headers: { 'content-type': 'application/xml' },
      })
    }
    if (url === DISCOVERY_INDEX_URL) {
      return new Response(
        `<html><body><a href="${DISCOVERY_PAGE_URL}">New program</a></body></html>`,
        {
          status: 200,
          headers: { 'content-type': 'text/html' },
        },
      )
    }
    if (url === DISCOVERY_PAGE_URL) {
      return new Response(PAGE_HTML, {
        status: 200,
        headers: { 'content-type': 'text/html' },
      })
    }
    return new Response('not found', {
      status: 404,
      headers: { 'content-type': 'text/plain' },
    })
  })

  const result = await run(f, {
    fetchImpl,
    router: fakeRouter({ discoveryPageUrl: DISCOVERY_PAGE_URL }).router,
  })

  expect(result.summary.status).toBe('complete')
  expect(result.summary.candidates).toBe(1)
  expect(result.report.candidates).toBe(1)
  expect(result.report.discovery?.accepted).toBe(1)
  expect(result.report.discovery?.stopReason).toBe('no-signal')
  // The routing pass runs, cannot publish this fixture (its quotes point at a
  // different page), and must say so rather than leave the queue silently stuck.
  expect(result.report.discovery?.routed).toEqual([])
  expect(result.report.discovery?.errors.length).toBeGreaterThan(0)

  const queue = JSON.parse(readFileSync(f.config.candidatesPath, 'utf8')) as {
    candidates: Array<{ officialUrl: string; status: string }>
  }
  expect(queue.candidates).toHaveLength(1)
  expect(queue.candidates[0]?.officialUrl).toBe(DISCOVERY_PAGE_URL)
  expect(queue.candidates[0]?.status).toBe('pending-review')
  expect(readFileSync(path.join(f.dataDir, 'example-program.json'), 'utf8')).toBe(programBefore)
})

test('a pending candidate is routed even when discovery is switched off', async () => {
  const PENDING_URL = 'https://example.org/scholarships/pending/'
  const f = fixture()
  mkdirSync(path.dirname(f.config.candidatesPath), { recursive: true })
  writeFileSync(
    f.config.candidatesPath,
    JSON.stringify({
      version: 1,
      candidates: [
        {
          candidateId: 'pending-scholarship',
          title: 'Pending Scholarship 2027',
          provider: 'Example Provider',
          country: 'Pakistan',
          officialUrl: PENDING_URL,
          deadline: DEADLINE,
          applyUrl: APPLY_URL,
          evidence: [
            {
              field: 'deadline',
              quote: 'close on 1 December 2027',
              sourceUrl: PENDING_URL,
            },
          ],
          sourceId: 'search',
          discoveredAt: NOW.toISOString(),
          status: 'pending-review',
        },
      ],
    }),
  )

  // Quotes must belong to the page they were extracted from, so the fixture
  // extraction is retargeted at the pending page.
  const base = fakeRouter()
  const extraction = extractionFixture()
  const pendingExtraction: Extraction = {
    ...extraction,
    cycles: extraction.cycles.map((cycle) => ({
      ...cycle,
      evidence: cycle.evidence.map((item) => ({ ...item, sourceUrl: PENDING_URL })),
    })),
  }
  const router: Router = {
    available: base.router.available,
    complete: async (request, options) => {
      if (request.task === 'extract' || request.task === 'extract-long') {
        return {
          text: JSON.stringify(
            request.user.includes(PENDING_URL) ? pendingExtraction : extraction,
          ),
          providerId: 'groq',
          model: 'test-model',
        }
      }
      return base.router.complete(request, options)
    },
  }

  const result = await run(f, { discovery: false, router })

  expect(result.summary.status).toBe('complete')
  expect(result.summary.published).toContain('pending-scholarship-2027')

  const queue = JSON.parse(readFileSync(f.config.candidatesPath, 'utf8')) as {
    candidates: Array<{ status: string; programId?: string }>
  }
  expect(queue.candidates[0]?.status).toBe('published')
  expect(queue.candidates[0]?.programId).toBe('pending-scholarship-2027')
  expect(existsSync(path.join(f.dataDir, 'pending-scholarship-2027.json'))).toBe(true)
})

test('parseArgs reads defaults and flags and rejects unknown options', () => {
  expect(parseArgs([])).toEqual({
    maxItems: 20,
    sourceId: undefined,
    dryRun: false,
    live: false,
    discovery: true,
    forceSearch: false,
  })
  expect(parseArgs(['--max-items', '5', '--source', 'chevening', '--dry-run', '--live'])).toEqual({
    maxItems: 5,
    sourceId: 'chevening',
    dryRun: true,
    live: true,
    discovery: true,
    forceSearch: false,
  })
  expect(parseArgs(['--no-discovery']).discovery).toBe(false)
  expect(parseArgs(['--force-search']).forceSearch).toBe(true)
  expect(() => parseArgs(['--unknown'])).toThrow()
  expect(() => parseArgs(['--max-items', '0'])).toThrow(/positive integer/)
})

test('an image page is read by the vision path and published', async () => {
  const f = fixture()
  const store = createMemoryStore()
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

  const imageFetch: FetchLike = vi.fn(async (url: string) => {
    if (url.endsWith('/robots.txt')) {
      return new Response('User-agent: *\nAllow: /\n', {
        status: 200,
        headers: { 'content-type': 'text/plain' },
      })
    }
    return new Response(png, { status: 200, headers: { 'content-type': 'image/png' } })
  })

  const imageExtraction = extractionFixture()
  const router: Router = {
    available: (task) => (task === 'verify-image' ? ['gemini'] : ['gemini']),
    complete: async (request: AiRequest) => {
      if (request.task === 'extract-image') {
        // The request must carry the image bytes.
        if (!request.image || request.image.mimeType !== 'image/png') {
          throw new Error('extract-image request did not include the image')
        }
        return { text: JSON.stringify(imageExtraction), providerId: 'gemini', model: 'test' }
      }
      const field = /Field: (\w+)/.exec(request.user)?.[1] ?? 'deadline'
      const quote =
        field === 'applyUrl' ? 'Apply at https://example.org/apply/' : 'close on 1 December 2027'
      return {
        text: JSON.stringify({ agreed: true, quote, reason: 'ok' }),
        providerId: 'gemini',
        model: 'test',
      }
    },
  }

  const result = await run(f, { store, router, fetchImpl: imageFetch })

  expect(result.summary.status).toBe('complete')
  expect(result.summary.published).toEqual(['example-program'])
  const program = readProgram(f)
  expect(program.cycles[0]!.dates.deadline).toBe(DEADLINE)
  // A vision-confirmed deadline is verified; the second model agreed.
  expect(program.cycles[0]!.verification.deadline).toBe('verified')
})

test('warns when a discovery monitor source is a bare portal root with no index', async () => {
  // A monitor source with programId null and a bare root URL, no index page.
  const gated = source({
    sourceId: 'gated',
    programId: null,
    pageUrls: ['https://portal.example.org/'],
    indexUrls: [],
    discovery: true,
    mode: 'monitor',
  })
  const f = fixture([source(), gated])
  const result = await run(f, { discovery: true })

  expect(
    result.summary.warnings.some(
      (w) => w.includes('gated') && w.includes('bare portal root'),
    ),
  ).toBe(true)
})

test('a run prunes old call history and keeps today', async () => {
  const f = fixture()
  let state = emptyState()
  state = recordProviderCall(state, 'groq', '2020-01-01')
  state = recordProviderCall(state, 'groq', '2026-11-27')
  const store = createMemoryStore(state)

  await run(f, { store, router: fakeRouter().router })

  const usage = store.get().providers.groq!
  expect(usage.callsByDay['2020-01-01']).toBeUndefined()
  expect(usage.callsByDay['2026-11-27']).toBeGreaterThanOrEqual(1)
})

test('the report counts the known pages the item cap left behind', async () => {
  const f = fixture([
    source({ pageUrls: [PAGE_URL, 'https://example.org/scholarships/second/'] }),
  ])
  const store = createMemoryStore()

  const capped = await run(f, { store, maxItems: 1 })
  expect(capped.report.checked).toBe(1)
  expect(capped.report.remaining).toBe(1)

  const drained = await run(f, { store, maxItems: 20, now: LATER })
  expect(drained.report.remaining).toBe(0)
})
