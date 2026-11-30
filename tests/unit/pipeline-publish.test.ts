import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { expect, test } from 'vitest'
import { parseProgram, type Program } from '../../src/lib/schema'
import {
  cycleIdFromLabel,
  mergeExtraction,
  refreshProgramSources,
  setRunStatusLive,
  writeProgramFile,
  type MergeOptions,
} from '../../scripts/pipeline/publish'
import type { Extraction, SourceConfig } from '../../scripts/pipeline/types'

const PAGE_URL = 'https://example.org/scholarships/'
const APPLY_URL = 'https://example.org/apply/'

const SOURCE: SourceConfig = {
  sourceId: 'test-source',
  programId: 'test-program',
  provider: 'Test Provider',
  officialHosts: ['example.org'],
  pageUrls: [PAGE_URL],
  indexUrls: [],
  discovery: false,
  archived: false,
  mode: 'extract',
}

function baseProgram(): Program {
  return {
    programId: 'test-program',
    title: 'Test Scholarship',
    provider: 'Test Provider',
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
        apply: { url: APPLY_URL, portalName: 'Portal', fee: null },
      },
    ],
    sources: [{ url: PAGE_URL, title: null, lastVerified: '2026-11-20' }],
    firstSeen: '2026-11-18T00:00:00.000Z',
    lastUpdated: '2026-11-20T00:00:00.000Z',
  }
}

function baseExtraction(overrides: Partial<Extraction['cycles'][number]> = {}): Extraction {
  const cycle = {
    label: '2027/28 intake',
    status: null,
    dates: {
      opens: '2027-08-01',
      deadline: '2027-12-01',
      resultsDate: null,
      studyStart: null,
    },
    apply: { url: 'https://example.org/apply-2027/', portalName: 'Portal 2027', fee: 'Free' },
    evidence: [],
    ...overrides,
  }

  return { pageKind: 'program', cycles: [cycle], guide: null }
}

function options(overrides: Partial<MergeOptions> = {}): MergeOptions {
  return {
    today: '2026-11-27',
    now: new Date('2026-11-27T06:00:00.000Z'),
    ...overrides,
  }
}

test('cycleIdFromLabel prefers the first year in the label', () => {
  expect(cycleIdFromLabel('2027/28 intake', null)).toBe('2027')
  expect(cycleIdFromLabel('Intake 2028-29', null)).toBe('2028')
  expect(cycleIdFromLabel('Autumn intake', '2029-01-01')).toBe('2029')
  expect(cycleIdFromLabel(null, '2026-04-01')).toBe('2026')
  expect(cycleIdFromLabel(null, null)).toBe('current')
})

test('a null label derives a readable cycle label from the deadline year', () => {
  const extraction = baseExtraction({
    label: null,
    dates: {
      opens: null,
      deadline: '2026-04-01',
      resultsDate: null,
      studyStart: null,
    },
    apply: { url: null, portalName: null, fee: null },
  })

  const merged = mergeExtraction(baseProgram(), extraction, SOURCE, options())
  const created = merged.cycles.find((cycle) => cycle.cycleId === '2026')

  expect(created).toBeDefined()
  expect(created!.label).toBe('2026 application cycle')
})

test('an explicit closed status applies when the page has no dates', () => {
  const extraction = baseExtraction({
    label: '2028-2029',
    status: 'closed',
    dates: {
      opens: null,
      deadline: null,
      resultsDate: null,
      studyStart: null,
    },
    apply: { url: null, portalName: null, fee: null },
  })

  const merged = mergeExtraction(baseProgram(), extraction, SOURCE, options())
  const created = merged.cycles.find((cycle) => cycle.cycleId === '2028')

  expect(created).toBeDefined()
  expect(created!.status).toBe('closed')
  expect(created!.dates.deadline).toBeNull()
  expect(created!.apply.url).toBeNull()
})

test('dates win over an explicit status when both are present', () => {
  const extraction = baseExtraction({ status: 'closed' })

  const merged = mergeExtraction(baseProgram(), extraction, SOURCE, options())
  const cycle = merged.cycles.find((entry) => entry.cycleId === '2027')

  expect(cycle!.status).toBe('upcoming')
})

test('a new cycle is appended and existing cycles are untouched', () => {
  const program = baseProgram()
  const original = structuredClone(program)
  const extraction = baseExtraction({
    label: '2028/29 intake',
    dates: {
      opens: '2028-08-01',
      deadline: '2028-11-03',
      resultsDate: null,
      studyStart: null,
    },
    apply: { url: 'https://example.org/apply-2028/', portalName: null, fee: null },
  })

  const merged = mergeExtraction(program, extraction, SOURCE, options())

  expect(merged.cycles).toHaveLength(2)
  expect(merged.cycles[0]).toEqual(original.cycles[0])
  expect(merged.cycles[1]!.cycleId).toBe('2028')
  expect(merged.firstSeen).toBe(original.firstSeen)
  expect(merged.lastUpdated).toBe('2026-11-27T06:00:00.000Z')
})

test('a cycle with the same cycleId is updated, not duplicated', () => {
  const merged = mergeExtraction(baseProgram(), baseExtraction(), SOURCE, options())

  expect(merged.cycles).toHaveLength(1)
  expect(merged.cycles[0]!.cycleId).toBe('2027')
  expect(merged.cycles[0]!.dates.deadline).toBe('2027-12-01')
})

test('a null extracted date keeps the existing date', () => {
  const extraction = baseExtraction({
    dates: {
      opens: null,
      deadline: null,
      resultsDate: null,
      studyStart: null,
    },
  })

  const merged = mergeExtraction(baseProgram(), extraction, SOURCE, options())

  expect(merged.cycles[0]!.dates.deadline).toBe('2027-11-03')
  expect(merged.cycles[0]!.dates.opens).toBe('2027-08-01')
})

test('an extracted deadline replaces the existing date', () => {
  const merged = mergeExtraction(baseProgram(), baseExtraction(), SOURCE, options())

  expect(merged.cycles[0]!.dates.deadline).toBe('2027-12-01')
  expect(merged.cycles[0]!.dates.opens).toBe('2027-08-01')
})

test('an extracted apply URL replaces the old one', () => {
  const merged = mergeExtraction(baseProgram(), baseExtraction(), SOURCE, options())

  expect(merged.cycles[0]!.apply.url).toBe('https://example.org/apply-2027/')
  expect(merged.cycles[0]!.apply.portalName).toBe('Portal 2027')
})

test('a null apply URL keeps the existing URL', () => {
  const extraction = baseExtraction({
    apply: { url: null, portalName: null, fee: null },
  })

  const merged = mergeExtraction(baseProgram(), extraction, SOURCE, options())

  expect(merged.cycles[0]!.apply.url).toBe(APPLY_URL)
})

test('the guide is replaced when the extraction provides one', () => {
  const extraction = baseExtraction()
  extraction.guide = {
    steps: ['Apply online'],
    documents: ['Passport'],
    tips: [],
    timeline: [],
  }

  const merged = mergeExtraction(baseProgram(), extraction, SOURCE, options())

  expect(merged.guide.steps).toEqual(['Apply online'])
  expect(merged.guide.documents).toEqual(['Passport'])
})

test('a null guide keeps the existing guide', () => {
  const program = baseProgram()
  program.guide = { steps: ['Keep'], documents: [], tips: [], timeline: [] }

  const merged = mergeExtraction(program, baseExtraction(), SOURCE, options())

  expect(merged.guide.steps).toEqual(['Keep'])
})

test('status is derived from the merged dates', () => {
  const base = baseProgram()

  expect(
    mergeExtraction(base, baseExtraction(), SOURCE, options({ today: '2027-01-01' })).cycles[0]!
      .status,
  ).toBe('upcoming')
  expect(
    mergeExtraction(base, baseExtraction(), SOURCE, options({ today: '2027-11-03' })).cycles[0]!
      .status,
  ).toBe('open')
  expect(
    mergeExtraction(base, baseExtraction(), SOURCE, options({ today: '2027-12-02' })).cycles[0]!
      .status,
  ).toBe('closed')
})

test('an archived cycle stays archived', () => {
  const program = baseProgram()
  program.cycles[0]!.status = 'archived'

  const merged = mergeExtraction(program, baseExtraction(), SOURCE, options())

  expect(merged.cycles[0]!.status).toBe('archived')
})

test('identity fields are unchanged', () => {
  const program = baseProgram()
  const merged = mergeExtraction(program, baseExtraction(), SOURCE, options())

  for (const key of [
    'programId',
    'title',
    'provider',
    'country',
    'officialUrl',
    'fundedLevels',
    'applicantStages',
    'eligibility',
    'funding',
    'firstSeen',
  ] as const) {
    expect(merged[key], key).toEqual(program[key])
  }
})

test('the page the robot read joins the program source list', () => {
  const merged = mergeExtraction(baseProgram(), baseExtraction(), SOURCE, options())
  const source = merged.sources.find((entry) => entry.url === PAGE_URL)!

  expect(source).toBeDefined()
  expect(source.lastVerified).toBe('2026-11-27')
  expect(merged.sources).toHaveLength(1)
})

test('refreshProgramSources adds new pages, keeps titles, and bumps lastVerified', () => {
  const existing = [
    { url: PAGE_URL, title: 'Official page', lastVerified: '2026-11-20' },
  ]

  const next = refreshProgramSources(
    existing,
    [PAGE_URL, 'https://example.org/faq/', 'http://insecure.example/'],
    '2026-11-27',
  )

  expect(next).toHaveLength(2)
  expect(next[0]).toEqual({ url: PAGE_URL, title: 'Official page', lastVerified: '2026-11-27' })
  expect(next[1]).toEqual({ url: 'https://example.org/faq/', title: null, lastVerified: '2026-11-27' })
  expect(next.some((entry) => entry.url.startsWith('http://'))).toBe(false)
})

test('writeProgramFile writes valid JSON atomically and leaves no temp file', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'programs-'))

  writeProgramFile(baseProgram(), dir)

  const files = readdirSync(dir)
  expect(files).toEqual(['test-program.json'])
  expect(files.some((name) => name.endsWith('.tmp'))).toBe(false)

  const raw = readFileSync(path.join(dir, 'test-program.json'), 'utf8')
  expect(raw.endsWith('\n')).toBe(true)
  expect(parseProgram(JSON.parse(raw)).programId).toBe('test-program')
})

test('setRunStatusLive writes live mode and an ISO timestamp', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'run-status-'))
  const file = path.join(dir, 'run-status.json')
  writeFileSync(file, JSON.stringify({ mode: 'sample', lastSuccessfulRun: null }))

  setRunStatusLive(file, new Date('2026-11-27T06:00:00.000Z'))

  expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({
    mode: 'live',
    lastSuccessfulRun: '2026-11-27T06:00:00.000Z',
  })
  expect(readdirSync(dir)).toEqual(['run-status.json'])
})

test('details pass through unchanged when the extraction provides them', () => {
  const extraction = {
    ...baseExtraction(),
    details: [{ type: 'bullets' as const, heading: 'Docs', items: ['CNIC'] }],
  } as Extraction
  const merged = mergeExtraction(baseProgram(), extraction, SOURCE, options())
  expect(merged.details).toEqual(extraction.details)
})

test('empty extraction details keep the existing details', () => {
  const program = { ...baseProgram(), details: [{ type: 'heading' as const, heading: 'Keep' }] }
  const merged = mergeExtraction(program, baseExtraction(), SOURCE, options())
  expect(merged.details).toEqual(program.details)
})