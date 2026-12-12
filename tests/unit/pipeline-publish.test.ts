import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { expect, test } from 'vitest'
import { parseProgram, type Program } from '../../src/lib/schema'
import { loadConfig } from '../../scripts/pipeline/config'
import {
  cycleIdFromLabel,
  mergeExtraction,
  normalizeDate,
  normalizeFundingType,
  normalizeLevels,
  normalizeNumber,
  publishDraft,
  refreshProgramSources,
  type PublishDraftInput,
  setRunStatusLive,
  writeProgramFile,
  type MergeOptions,
} from '../../scripts/pipeline/publish'
import type { ProgramDraft, ResearchSeed } from '../../scripts/pipeline/agent/types'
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
    verification: 'verified',
    grades: [],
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

test('an explicit closed status wins over future dates', () => {
  const extraction = baseExtraction({ status: 'closed' })

  const merged = mergeExtraction(baseProgram(), extraction, SOURCE, options())
  const cycle = merged.cycles.find((entry) => entry.cycleId === '2027')

  // The provider said closed; a stored future deadline must not reopen it.
  expect(cycle!.status).toBe('closed')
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

test('a refresh that omits a stored cycle still closes it after its deadline', () => {
  const program = baseProgram()
  const extraction = baseExtraction({
    label: 'General intake',
    dates: { opens: null, deadline: null, resultsDate: null, studyStart: null },
    apply: { url: null, portalName: null, fee: null },
  })

  const merged = mergeExtraction(program, extraction, SOURCE, options({ today: '2027-12-02' }))

  const stored = merged.cycles.find((cycle) => cycle.cycleId === '2027')
  expect(stored!.status).toBe('closed')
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

test('refreshProgramSources stores a title read from the page', () => {
  const next = refreshProgramSources(
    [{ url: PAGE_URL, title: null, lastVerified: '2026-11-20' }],
    [
      { url: PAGE_URL, title: 'NOP Summer Coaching Session | LUMS' },
      { url: 'https://example.org/new/', title: 'FAQ' },
    ],
    '2026-11-27',
  )

  expect(next[0]).toEqual({
    url: PAGE_URL,
    title: 'NOP Summer Coaching Session | LUMS',
    lastVerified: '2026-11-27',
  })
  expect(next[1]).toEqual({ url: 'https://example.org/new/', title: 'FAQ', lastVerified: '2026-11-27' })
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
test('normalizes model level names onto the published enum', () => {
  expect(normalizeLevels(['Undergraduate', 'Masters', 'PhD'])).toEqual([
    'bachelor',
    'master',
    'phd',
  ])
  expect(
    normalizeLevels([
      "Bachelor's degree",
      "Master's degree",
      'Doctoral degree',
      "Bachelor's degree in engineering",
      'Master of Science',
    ]),
  ).toEqual(['bachelor', 'master', 'phd'])
  expect(normalizeLevels(['HSSC (Intermediate)', 'Secondary School Certificate'])).toEqual([
    'intermediate',
    'matric',
  ])
  expect(normalizeLevels(['underwater basket weaving', 'diploma'])).toEqual([])
  expect(normalizeFundingType('Fully Funded')).toBe('fully-funded')
  expect(normalizeFundingType('tuition-only')).toBe('tuition')
})

test('publishDraft only publishes fields the verifier passed', () => {
  const seed: ResearchSeed = {
    seedId: 'test-seed',
    programId: null,
    title: 'Test Scholarship',
    provider: 'Test Provider',
    country: 'Pakistan',
    officialUrl: 'https://example.org/',
    officialHosts: ['example.org'],
  }
  const draft: ProgramDraft = {
    title: 'Test Scholarship',
    provider: 'Test Provider',
    providerType: 'gov',
    country: 'Pakistan',
    fundedLevels: ['Undergraduate'],
    applicantStages: ['matriculation'],
    fields: ['All subjects'],
    eligibility: {
      nationalities: ['PK'],
      ageMax: 25,
      minDegree: null,
      minMarks: null,
      englishTest: 'IELTS',
      experienceYears: null,
      other: [],
    },
    funding: {
      type: 'fully-funded',
      tuitionCovered: true,
      monthlyStipend: null,
      currency: 'PKR',
      otherBenefits: [],
    },
    guide: { steps: ['Apply'], documents: [], tips: [], timeline: [] },
    cycles: [
      {
        label: '2027',
        status: 'upcoming',
        dates: { opens: null, deadline: '2027-01-15', resultsDate: null, studyStart: null },
        apply: { url: 'https://example.org/apply', portalName: null, fee: null },
      },
    ],
    sources: [{ url: 'https://example.org/', title: null, lastVerified: '2026-12-01' }],
  }
  const config = loadConfig({ GEMINI_API_KEY: 'g' }, '/srv/app')

  const program = publishDraft({
    seed,
    draft,
    // fundedLevels, applicantStages, funding.type, and the deadline were
    // flagged by the verifier: none of them may reach the published file.
    passedFields: ['fields', 'eligibility.nationalities', 'cycles[0].label'],
    sources: [{ url: 'https://example.org/', title: null, parentUrl: null, class: 'official-provider' }],
    existing: null,
    config,
    today: '2026-12-01',
    now: new Date('2026-12-01T00:00:00Z'),
  })

  expect(program.fundedLevels).toEqual([])
  expect(program.applicantStages).toEqual([])
  expect(program.funding.type).toBe('unknown')
  expect(program.eligibility.ageMax).toBeNull()
  expect(program.cycles[0]!.dates.deadline).toBeNull()
  expect(program.cycles[0]!.apply.url).toBeNull()
  expect(parseProgram(program).programId).toBe('test-scholarship')
})

test('publishDraft drops a draft cycle with no verified fact', () => {
  const config = loadConfig({ GEMINI_API_KEY: 'g' }, '/srv/app')
  const seed: ResearchSeed = {
    seedId: 'test-seed',
    programId: 'test-program',
    title: 'Test Scholarship',
    provider: 'Test Provider',
    country: 'Pakistan',
    officialUrl: 'https://example.org/',
    officialHosts: ['example.org'],
  }
  const existing = baseProgram()
  const draft: ProgramDraft = {
    title: existing.title,
    provider: existing.provider,
    providerType: existing.providerType,
    country: existing.country,
    fundedLevels: existing.fundedLevels,
    applicantStages: existing.applicantStages,
    fields: existing.fields,
    eligibility: existing.eligibility,
    funding: existing.funding,
    guide: existing.guide,
    cycles: [
      {
        label: '2028/29 intake',
        status: 'upcoming',
        dates: { opens: null, deadline: null, resultsDate: null, studyStart: null },
        apply: { url: null, portalName: null, fee: null },
      },
      {
        label: 'General',
        status: 'upcoming',
        dates: { opens: null, deadline: null, resultsDate: null, studyStart: null },
        apply: { url: null, portalName: null, fee: null },
      },
    ],
    sources: [{ url: PAGE_URL, title: null, lastVerified: '2026-12-01' }],
  }

  const program = publishDraft({
    seed,
    draft,
    // Only the first cycle's label passed. The placeholder "General" cycle
    // has no verified fact and must not appear beside the real cycles.
    passedFields: ['fields', 'cycles[0].label'],
    sources: [{ url: PAGE_URL, title: null, parentUrl: null, class: 'official-provider' }],
    existing,
    config,
    today: '2026-12-01',
    now: new Date('2026-12-01T00:00:00Z'),
  })

  expect(program.cycles.map((cycle) => cycle.label)).toEqual([
    '2027/28 intake',
    '2028/29 intake',
  ])
})

test('publishDraft clears a stored apply URL the verifier rejected', () => {
  const config = loadConfig({ GEMINI_API_KEY: 'g' }, '/srv/app')
  const seed: ResearchSeed = {
    seedId: 'test-seed',
    programId: 'test-program',
    title: 'Test Scholarship',
    provider: 'Test Provider',
    country: 'Pakistan',
    officialUrl: 'https://example.org/',
    officialHosts: ['example.org'],
  }
  const existing = baseProgram()
  const draft: ProgramDraft = {
    title: existing.title,
    provider: existing.provider,
    providerType: existing.providerType,
    country: existing.country,
    fundedLevels: existing.fundedLevels,
    applicantStages: existing.applicantStages,
    fields: existing.fields,
    eligibility: existing.eligibility,
    funding: existing.funding,
    guide: existing.guide,
    cycles: [
      {
        label: '2027/28 intake',
        status: 'upcoming',
        dates: {
          opens: '2027-08-01',
          deadline: '2027-11-03',
          resultsDate: null,
          studyStart: null,
        },
        apply: { url: 'https://broken.example/dead', portalName: 'Broken', fee: null },
      },
    ],
    sources: [{ url: PAGE_URL, title: null, lastVerified: '2026-12-01' }],
  }

  const program = publishDraft({
    seed,
    draft,
    // The verifier passed the dates but rejected the URL. The stored apply
    // block must be cleared, never silently restored.
    passedFields: ['fields', 'cycles[0].label', 'cycles[0].dates.deadline'],
    sources: [{ url: PAGE_URL, title: null, parentUrl: null, class: 'official-provider' }],
    existing,
    config,
    today: '2026-12-01',
    now: new Date('2026-12-01T00:00:00Z'),
  })

  expect(program.cycles[0]!.apply).toEqual({ url: null, portalName: null, fee: null })
  expect(program.cycles[0]!.dates.deadline).toBe('2027-11-03')
})

test('publishDraft keeps existing cycles when no draft cycle passed', () => {
  const config = loadConfig({ GEMINI_API_KEY: 'g' }, '/srv/app')
  const seed: ResearchSeed = {
    seedId: 'test-seed',
    programId: 'test-program',
    title: 'Test Scholarship',
    provider: 'Test Provider',
    country: 'Pakistan',
    officialUrl: 'https://example.org/',
    officialHosts: ['example.org'],
  }
  const existing = baseProgram()
  const draft: ProgramDraft = {
    title: existing.title,
    provider: existing.provider,
    providerType: existing.providerType,
    country: existing.country,
    fundedLevels: existing.fundedLevels,
    applicantStages: existing.applicantStages,
    fields: existing.fields,
    eligibility: existing.eligibility,
    funding: existing.funding,
    guide: existing.guide,
    cycles: [
      {
        label: 'General',
        status: 'upcoming',
        dates: { opens: null, deadline: null, resultsDate: null, studyStart: null },
        apply: { url: null, portalName: null, fee: null },
      },
    ],
    sources: [{ url: PAGE_URL, title: null, lastVerified: '2026-12-01' }],
  }

  const program = publishDraft({
    seed,
    draft,
    passedFields: ['fields'],
    sources: [{ url: PAGE_URL, title: null, parentUrl: null, class: 'official-provider' }],
    existing,
    config,
    today: '2026-12-01',
    now: new Date('2026-12-01T00:00:00Z'),
  })

  expect(program.cycles).toEqual(existing.cycles)
})

test('publishDraft does not append a second empty cycle', () => {
  const config = loadConfig({ GEMINI_API_KEY: 'g' }, '/srv/app')
  const seed: ResearchSeed = {
    seedId: 'test-seed',
    programId: 'test-program',
    title: 'Test Scholarship',
    provider: 'Test Provider',
    country: 'Pakistan',
    officialUrl: 'https://example.org/',
    officialHosts: ['example.org'],
  }
  const existing = baseProgram()
  existing.cycles[0]!.dates = {
    opens: null,
    deadline: null,
    resultsDate: null,
    studyStart: null,
  }
  existing.cycles[0]!.apply = { url: null, portalName: null, fee: null }
  const draft: ProgramDraft = {
    title: existing.title,
    provider: existing.provider,
    providerType: existing.providerType,
    country: existing.country,
    fundedLevels: existing.fundedLevels,
    applicantStages: existing.applicantStages,
    fields: existing.fields,
    eligibility: existing.eligibility,
    funding: existing.funding,
    guide: existing.guide,
    cycles: [
      {
        label: 'General',
        status: 'upcoming',
        dates: { opens: null, deadline: null, resultsDate: null, studyStart: null },
        apply: { url: null, portalName: null, fee: null },
      },
    ],
    sources: [{ url: PAGE_URL, title: null, lastVerified: '2026-12-01' }],
  }

  const program = publishDraft({
    seed,
    draft,
    passedFields: ['fields', 'cycles[0].label'],
    sources: [{ url: PAGE_URL, title: null, parentUrl: null, class: 'official-provider' }],
    existing,
    config,
    today: '2026-12-01',
    now: new Date('2026-12-01T00:00:00Z'),
  })

  expect(program.cycles).toHaveLength(1)
  expect(program.cycles[0]!.label).toBe('2027/28 intake')
})

test('publishDraft publishes details only when the verifier passed them', () => {
  const seed: ResearchSeed = {
    seedId: 'test-seed',
    programId: null,
    title: 'Test Scholarship',
    provider: 'Test Provider',
    country: 'Pakistan',
    officialUrl: 'https://example.org/',
    officialHosts: ['example.org'],
  }
  const draft: ProgramDraft = {
    title: 'Test Scholarship',
    provider: 'Test Provider',
    providerType: 'gov',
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
      type: 'unknown',
      tuitionCovered: false,
      monthlyStipend: null,
      currency: null,
      otherBenefits: [],
    },
    guide: { steps: [], documents: [], tips: [], timeline: [] },
    details: [
      { type: 'bullets', heading: 'Documents', items: ['CNIC', 'Transcript'] },
      { type: 'table', columns: ['Criterion', 'Weight'], rows: [['Marks', '40%']] },
    ],
    cycles: [
      {
        label: '2027',
        status: 'upcoming',
        dates: { opens: null, deadline: null, resultsDate: null, studyStart: null },
        apply: { url: null, portalName: null, fee: null },
      },
    ],
    sources: [],
  }
  const config = loadConfig({ GEMINI_API_KEY: 'g' }, '/srv/app')
  const input: Omit<PublishDraftInput, 'passedFields'> = {
    seed,
    draft,
    sources: [{ url: 'https://example.org/', title: null, parentUrl: null, class: 'official-provider' }],
    existing: null,
    config,
    today: '2026-12-01',
    now: new Date('2026-12-01T00:00:00Z'),
  }

  const passed = publishDraft({ ...input, passedFields: ['details'] })
  expect(passed.details).toEqual(draft.details)

  const dropped = publishDraft({ ...input, passedFields: [] })
  expect(dropped.details).toBeUndefined()

  // A later unverified run that reports no details must not erase the ones an
  // earlier verified run published.
  const stored = [{ type: 'paragraph' as const, text: 'Stored detail' }]
  const withoutDetails: ProgramDraft = { ...draft }
  delete withoutDetails.details
  const kept = publishDraft({
    ...input,
    draft: withoutDetails,
    existing: { ...baseProgram(), details: stored },
    verification: 'unverified',
    passedFields: [],
  })
  expect(kept.details).toEqual(stored)
})

test('publishDraft closes a cycle whose kept dates have passed', () => {
  const config = loadConfig({ GEMINI_API_KEY: 'g' }, '/srv/app')
  const seed: ResearchSeed = {
    seedId: 'test-seed',
    programId: 'test-program',
    title: 'Test Scholarship',
    provider: 'Test Provider',
    country: 'Pakistan',
    officialUrl: 'https://example.org/',
    officialHosts: ['example.org'],
  }
  const existing = baseProgram()
  existing.cycles[0]!.dates = {
    opens: '2026-02-01',
    deadline: '2026-04-30',
    resultsDate: null,
    studyStart: null,
  }
  existing.cycles[0]!.status = 'closed'
  const draft: ProgramDraft = {
    title: 'Test Scholarship',
    provider: 'Test Provider',
    providerType: 'gov',
    country: 'Pakistan',
    fundedLevels: ['master'],
    applicantStages: ['bachelor'],
    fields: ['All subjects'],
    eligibility: existing.eligibility,
    funding: existing.funding,
    guide: existing.guide,
    cycles: [
      {
        label: '2027/28 intake',
        status: 'upcoming',
        // The page only announces a future opening; it names no dates, so the
        // stored 2026 dates survive the merge and must decide the status.
        dates: { opens: null, deadline: null, resultsDate: null, studyStart: null },
        apply: { url: null, portalName: null, fee: null },
      },
    ],
    sources: [{ url: 'https://example.org/', title: null, lastVerified: '2026-12-01' }],
  }

  const program = publishDraft({
    seed,
    draft,
    passedFields: ['cycles[0].label'],
    sources: [{ url: 'https://example.org/', title: null, parentUrl: null, class: 'official-provider' }],
    existing,
    config,
    today: '2026-12-01',
    now: new Date('2026-12-01T00:00:00Z'),
  })

  expect(program.cycles[0]!.dates.deadline).toBe('2026-04-30')
  expect(program.cycles[0]!.status).toBe('closed')
})

test('unambiguous dates normalise to ISO and ambiguous ones are dropped', () => {
  expect(normalizeDate('2027-01-15')).toBe('2027-01-15')
  expect(normalizeDate('2027-01-15T00:00:00Z')).toBe('2027-01-15')
  expect(normalizeDate('15 November 2026')).toBe('2026-11-15')
  expect(normalizeDate('November 15, 2026')).toBe('2026-11-15')
  expect(normalizeDate('15/11/2026')).toBeNull()
  expect(normalizeDate('2026-02-30')).toBeNull()
  expect(normalizeDate('soon')).toBeNull()
})

test('a range is not collapsed into one number', () => {
  expect(normalizeNumber('18')).toBe(18)
  expect(normalizeNumber('PKR 10,000')).toBe(10000)
  expect(normalizeNumber('8-18 years')).toBeNull()
  expect(normalizeNumber('')).toBeNull()
})

test('publishDraft normalises a verifier fix instead of failing the schema', () => {
  const seed: ResearchSeed = {
    seedId: 'test-seed',
    programId: null,
    title: 'Test Scholarship',
    provider: 'Test Provider',
    country: 'Pakistan',
    officialUrl: 'https://example.org/',
    officialHosts: ['example.org'],
  }
  const draft: ProgramDraft = {
    title: 'Test Scholarship',
    provider: 'Test Provider',
    providerType: 'gov',
    country: 'Pakistan',
    fundedLevels: ['master'],
    applicantStages: ['bachelor'],
    fields: [],
    eligibility: {
      nationalities: ['PK'],
      ageMax: null,
      minDegree: 'bachelor',
      minMarks: null,
      englishTest: null,
      experienceYears: 5,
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
        // An empty label used to fail the whole program on write.
        label: '',
        status: 'upcoming',
        // The verifier may answer in a written format; publish converts it.
        dates: { opens: '15 November 2026', deadline: '2027-01-15', resultsDate: null, studyStart: null },
        apply: { url: 'https://example.org/apply', portalName: null, fee: null },
      },
    ],
    sources: [{ url: 'https://example.org/', title: null, lastVerified: '2026-12-01' }],
  }
  const config = loadConfig({ GEMINI_API_KEY: 'g' }, '/srv/app')
  const program = publishDraft({
    seed,
    draft,
    passedFields: [
      'fundedLevels',
      'applicantStages',
      'eligibility.minDegree',
      'eligibility.experienceYears',
      'funding.type',
      'cycles[0].label',
      'cycles[0].dates.opens',
      'cycles[0].dates.deadline',
      'cycles[0].apply.url',
    ],
    sources: [{ url: 'https://example.org/', title: null, parentUrl: null, class: 'official-provider' }],
    existing: null,
    config,
    today: '2026-12-01',
    now: new Date('2026-12-01T00:00:00Z'),
  })

  expect(program.cycles[0]!.label).toBe('2027 application cycle')
  expect(program.cycles[0]!.dates.opens).toBe('2026-11-15')
  expect(program.cycles[0]!.dates.deadline).toBe('2027-01-15')
  expect(program.eligibility.experienceYears).toBe(5)
  expect(parseProgram(program).programId).toBe('test-scholarship')
})

test('an unverified publish keeps reported dates and apply url despite no passed fields', () => {
  const config = loadConfig({ GEMINI_API_KEY: 'g' }, '/srv/app')
  const seed: ResearchSeed = {
    seedId: 'local',
    programId: null,
    title: 'Local School Award',
    provider: 'Small Private School',
    country: 'Pakistan',
    officialUrl: 'https://example.org/',
    officialHosts: ['example.org'],
  }
  const draft: ProgramDraft = {
    title: 'Local School Award',
    provider: 'Small Private School',
    providerType: 'org',
    country: 'Pakistan',
    fundedLevels: ['bachelor'],
    applicantStages: ['intermediate'],
    fields: ['All subjects'],
    eligibility: baseProgram().eligibility,
    funding: { ...baseProgram().funding, type: 'partial' },
    guide: baseProgram().guide,
    cycles: [
      {
        label: '2027 intake',
        status: 'upcoming',
        dates: { opens: null, deadline: '2027-03-31', resultsDate: null, studyStart: null },
        apply: { url: 'https://example.org/apply', portalName: null, fee: null },
      },
    ],
    sources: [{ url: 'https://example.org/', title: null, lastVerified: '2026-12-01' }],
  }

  const program = publishDraft({
    seed,
    draft,
    passedFields: [],
    sources: [{ url: 'https://example.org/', title: null, parentUrl: null, class: 'official-provider' }],
    existing: null,
    config,
    today: '2026-12-01',
    now: new Date('2026-12-01T00:00:00Z'),
    verification: 'unverified',
  })

  expect(program.verification).toBe('unverified')
  expect(program.cycles[0]!.dates.deadline).toBe('2027-03-31')
  expect(program.cycles[0]!.apply.url).toBe('https://example.org/apply')
  expect(program.funding.type).toBe('partial')
})

test('school-grade phrasings normalise onto their own grade level', () => {
  expect(normalizeLevels(['Grade 5'])).toEqual(['grade-5'])
  expect(normalizeLevels(['8th grade'])).toEqual(['grade-8'])
  expect(normalizeLevels(['Class 3'])).toEqual(['grade-3'])
  expect(normalizeLevels(['primary'])).toEqual([
    'grade-1',
    'grade-2',
    'grade-3',
    'grade-4',
    'grade-5',
  ])
  expect(normalizeLevels(['middle school'])).toEqual(['grade-6', 'grade-7', 'grade-8'])
  expect(normalizeLevels(['secondary', 'high school', 'Secondary School'])).toEqual(['matric'])
  expect(normalizeLevels(['higher secondary', 'Higher Secondary'])).toEqual(['intermediate'])
})

test('roman-numeral classes map below and above matric', () => {
  // The SSESP page says "Scholarships for Class VIII"; that applicant stage is
  // grade-8 even though the award pays for matric and intermediate.
  expect(normalizeLevels(['Class VIII'])).toEqual(['grade-8'])
  expect(normalizeLevels(['Class I', 'Class V'])).toEqual(['grade-1', 'grade-5'])
  expect(normalizeLevels(['Class IX', 'Class X'])).toEqual(['matric'])
  expect(normalizeLevels(['Class XI', 'Class XII'])).toEqual(['intermediate'])
})
