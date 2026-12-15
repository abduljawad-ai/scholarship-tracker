import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, test, vi } from 'vitest'
import type { Candidate, PipelineConfig } from '../../scripts/pipeline/types'

const mocks = vi.hoisted(() => ({
  runDiscovery: vi.fn(),
  runSearchDiscovery: vi.fn(),
}))

vi.mock('../../scripts/pipeline/discover', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../scripts/pipeline/discover')>()),
  runDiscovery: mocks.runDiscovery,
}))
vi.mock('../../scripts/pipeline/search/discover', () => ({
  runSearchDiscovery: mocks.runSearchDiscovery,
}))
vi.mock('../../scripts/pipeline/sources', () => ({
  loadSourcesWithDiscovered: () => [],
}))

const { discoverNewSources, discoveryReportOf, findPublishedDuplicate, markPublishedCandidates, rejectUnusableCandidates } = await import(
  '../../scripts/pipeline/discover-stage'
)

const now = new Date('2026-12-15T03:00:00Z')
const dirs: string[] = []

function tempDir(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'discover-stage-'))
  dirs.push(dir)
  return dir
}

function candidate(overrides: Partial<Candidate> = {}): Candidate {
  return {
    candidateId: 'candidate-a',
    title: 'A Scholarship',
    provider: 'A University',
    country: 'Pakistan',
    officialUrl: 'https://example.edu.pk/scholarship',
    sourceId: 'search',
    discoveredAt: now.toISOString(),
    status: 'pending-review',
    ...overrides,
  }
}

function searchResult(candidates: Candidate[]) {
  return {
    candidates,
    pages: new Map(),
    queries: ['scholarship for Pakistani students 2027'],
    skipped: [],
    errors: [],
    calls: 1,
    fetched: 2,
    stopReason: 'done',
  }
}

function configFor(dir: string): PipelineConfig {
  return {
    candidatesPath: path.join(dir, 'candidates.json'),
    dataDir: path.join(dir, 'programs'),
  } as PipelineConfig
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('discoverNewSources', () => {
  test('merges search candidates into the queue and keeps surface errors', async () => {
    const dir = tempDir()
    const config = configFor(dir)
    mocks.runDiscovery.mockResolvedValue({
      rounds: [],
      accepted: [],
      fetched: 3,
      queries: [],
      errors: ['one source timed out'],
      stopReason: 'no-signal',
    })
    mocks.runSearchDiscovery.mockResolvedValue(searchResult([candidate()]))

    const result = await discoverNewSources({
      config,
      router: {} as never,
      store: {} as never,
      now,
    })

    expect(result.errors).toContain('one source timed out')
    const saved = JSON.parse(readFileSync(config.candidatesPath, 'utf8')) as {
      candidates: Candidate[]
    }
    expect(saved.candidates.map((item) => item.candidateId)).toEqual(['candidate-a'])
  })

  test('reports a thrown surface as an error instead of failing the run', async () => {
    const dir = tempDir()
    mocks.runDiscovery.mockRejectedValue(new Error('boom'))
    mocks.runSearchDiscovery.mockResolvedValue(searchResult([]))

    const result = await discoverNewSources({
      config: configFor(dir),
      router: {} as never,
      store: {} as never,
      now,
    })

    expect(result.errors).toContain('discovery failed: boom')
  })
})

describe('discoveryReportOf', () => {
  test('carries the search surface into the report', () => {
    const report = discoveryReportOf({
      surface: {
        rounds: [{ round: 1, queries: ['q'], fetched: 2, accepted: 1, gaps: [], stopReason: null }],
        accepted: [candidate()],
        fetched: 2,
        queries: ['q'],
        errors: [],
        stopReason: 'round-cap',
      },
      search: searchResult([candidate()]) as never,
      errors: [],
    })

    expect(report?.accepted).toBe(1)
    expect(report?.search?.candidates).toBe(1)
  })

  test('returns null when discovery did nothing at all', () => {
    expect(discoveryReportOf({ surface: null, search: null, errors: [] })).toBeNull()
  })
})

describe('markPublishedCandidates', () => {
  test('settles a pending candidate whose page became a program', () => {
    const dir = tempDir()
    const config = configFor(dir)
    mkdirSync(config.dataDir, { recursive: true })
    copyFileSync(
      path.join(process.cwd(), 'src/data/programs/sindh-matric-scholarship.json'),
      path.join(config.dataDir, 'sindh-matric-scholarship.json'),
    )
    writeFileSync(
      config.candidatesPath,
      JSON.stringify({
        version: 1,
        candidates: [
          candidate({
            candidateId: 'matched',
            officialUrl: 'https://www.sef.org.pk/scholarship',
          }),
          candidate({ candidateId: 'unmatched', officialUrl: 'https://other.edu.pk/x' }),
        ],
      }),
    )

    expect(markPublishedCandidates(config, now)).toBe(1)

    const saved = JSON.parse(readFileSync(config.candidatesPath, 'utf8')) as {
      candidates: Candidate[]
    }
    const byId = new Map(saved.candidates.map((item) => [item.candidateId, item]))
    expect(byId.get('matched')?.status).toBe('published')
    expect(byId.get('matched')?.programId).toBe('sindh-matric-scholarship')
    expect(byId.get('unmatched')?.status).toBe('pending-review')
  })
})

function program(id: string, title: string, provider: string) {
  return { programId: id, title, provider } as never
}

describe('findPublishedDuplicate', () => {
  const programs = [
    program('rhodes-pk', 'The Rhodes Scholarship for Pakistan', 'The Rhodes Trust'),
    program('shared', 'Commonwealth Shared Scholarships', 'Commonwealth Scholarship Commission in the UK'),
    program('masters', 'Commonwealth Master’s Scholarships', 'Commonwealth Scholarship Commission in the UK (CSC UK)'),
    program('distance', 'Commonwealth Distance Learning Scholarships', 'UK Foreign, Commonwealth and Development Office'),
  ]

  test('a provider notice about a listed scholarship is a duplicate', () => {
    expect(
      findPublishedDuplicate(
        { title: 'The Rhodes Scholarship', provider: 'Rhodes Trust' },
        programs,
      )?.programId,
    ).toBe('rhodes-pk')
  })

  test('a university page for a listed scheme is a duplicate', () => {
    expect(
      findPublishedDuplicate(
        {
          title: 'Commonwealth Shared Scholarships Scheme - September 2027 entry *Now Closed*',
          provider: 'Commonwealth Scholarship Commission (CSC)',
        },
        programs,
      )?.programId,
    ).toBe('shared')
  })

  test('an acronym provider still matches the full university name', () => {
    const withUnsw = [
      program('unsw-award', 'International Student Award', 'University of New South Wales'),
    ]
    expect(
      findPublishedDuplicate(
        { title: 'International Student Award', provider: 'UNSW' },
        withUnsw,
      )?.programId,
    ).toBe('unsw-award')
  })

  test('a different provider name does not hide a duplicate award', () => {
    const withChinese = [
      program(
        'cgs-bilateral',
        'Chinese Government Scholarship Program 2027-28',
        'Higher Education Commission (HEC) Pakistan / China Scholarship Council, China',
      ),
    ]
    expect(
      findPublishedDuplicate(
        { title: 'Chinese Government Scholarship Program', provider: 'Chinese Government' },
        withChinese,
      )?.programId,
    ).toBe('cgs-bilateral')
  })

  test('a different award from the same provider is not a duplicate', () => {
    expect(
      findPublishedDuplicate(
        { title: 'Commonwealth Distance Learning Scholarships', provider: 'Commonwealth Scholarship Commission' },
        programs.filter((entry) => (entry as { programId: string }).programId !== 'distance'),
      ),
    ).toBeNull()
  })

  test('an unrelated provider with a similar word is not a duplicate', () => {
    expect(
      findPublishedDuplicate(
        { title: 'Scholarships for SAARC Students at BUP', provider: 'Bangladesh University of Professionals' },
        programs,
      ),
    ).toBeNull()
  })
})

describe('rejectUnusableCandidates', () => {
  test('rejects provider notices and duplicate pages, keeps the rest pending', () => {
    const dir = tempDir()
    const config = configFor(dir)
    mkdirSync(config.dataDir, { recursive: true })
    copyFileSync(
      path.join(process.cwd(), 'src/data/programs/sindh-matric-scholarship.json'),
      path.join(config.dataDir, 'sindh-matric-scholarship.json'),
    )
    writeFileSync(
      config.candidatesPath,
      JSON.stringify({
        version: 1,
        candidates: [
          candidate({
            candidateId: 'admin',
            title: 'Guidance for Referees – Rhodes Scholarship',
            officialUrl: 'https://www.rhodeshouse.ox.ac.uk/scholarships/guidance-for-referees/',
          }),
          candidate({
            candidateId: 'duplicate',
            title: 'Sindh School Education Scholarship Program (SSESP) 2027 entry',
            provider: 'Sindh Education Foundation, Government of Sindh',
            officialUrl: 'https://www.sef.org.pk/scholarship-program-2027',
          }),
          candidate({
            candidateId: 'fresh',
            title: 'Sindh IT Scholarship',
            provider: 'Government of Sindh',
            officialUrl: 'https://sindh.gov.pk/it-scholarship',
          }),
        ],
      }),
    )

    expect(rejectUnusableCandidates(config, now)).toBe(2)

    const saved = JSON.parse(readFileSync(config.candidatesPath, 'utf8')) as {
      candidates: Candidate[]
    }
    const byId = new Map(saved.candidates.map((item) => [item.candidateId, item]))
    expect(byId.get('admin')?.status).toBe('rejected')
    expect(byId.get('duplicate')?.status).toBe('rejected')
    expect(byId.get('duplicate')?.routeReason).toContain('sindh-matric-scholarship')
    expect(byId.get('fresh')?.status).toBe('pending-review')
  })
})
