import { existsSync } from 'node:fs'
import path from 'node:path'
import { expect, test } from 'vitest'
import { loadPrograms } from '../../src/lib/data'

const programs = loadPrograms()
const byId = (id: string) => programs.find((program) => program.programId === id)

test('an unknown tuition value is never published as false', () => {
  for (const program of programs) {
    expect(
      program.funding.tuitionCovered,
      `${program.programId} has a tuition claim with no evidence`,
    ).not.toBe(false)
  }
})

test('IBA NTHP carries the official cycle dates for both intakes', () => {
  const iba = byId('iba-karachi-nthp')
  expect(iba).toBeDefined()
  const cycle = (id: string) => iba!.cycles.find((entry) => entry.cycleId === id)
  expect(cycle('2027')).toMatchObject({
    status: 'closed',
    dates: { opens: '2026-10-07', deadline: '2026-12-15', resultsDate: '2027-02-01' },
  })
  expect(cycle('2028')).toMatchObject({
    status: 'open',
    dates: { opens: '2026-10-07', deadline: '2027-02-01', resultsDate: null },
  })
  const urls = iba!.sources.map((source) => source.url)
  expect(urls).toContain('https://nthp.iba.edu.pk/application-process-fall2027.php')
  expect(urls).toContain('https://nthp.iba.edu.pk/application-process-fall2028.php')
})

test('HEC CGSP carries its portal deadline, apply URL and official pages', () => {
  const cgsp = byId('hec-chinese-government-scholarship-bilateral')
  expect(cgsp).toBeDefined()
  expect(cgsp!.officialUrl).toBe(
    'https://www.hec.gov.pk/english/scholarshipsgrants/lao/CGSP/Pages/default.aspx',
  )
  expect(cgsp!.cycles[0]).toMatchObject({
    status: 'open',
    dates: { deadline: '2027-01-05' },
    apply: { url: 'https://scholarship.hec.gov.pk' },
  })
  const urls = cgsp!.sources.map((source) => source.url)
  for (const page of [
    'default.aspx',
    'Eligibility-Criteria.aspx',
    'Financial-Coverage.aspx',
    'How-to-Apply.aspx',
    'Required-Documents.aspx',
    'Program-Offered.aspx',
  ]) {
    expect(urls).toContain(
      `https://www.hec.gov.pk/english/scholarshipsgrants/lao/CGSP/Pages/${page}`,
    )
  }
  expect(cgsp!.guide.steps.join(' ')).toContain('https://www.campuschina.org')
  expect(cgsp!.guide.steps.join(' ')).toContain('5861')
  expect(cgsp!.guide.documents.length).toBeGreaterThan(0)
})

test('the duplicate CGSP Type-A record is gone', () => {
  expect(
    existsSync(
      path.join(
        process.cwd(),
        'src/data/programs/chinese-government-scholarship-programme-type-a-for-academic-2026.json',
      ),
    ),
  ).toBe(false)
  expect(byId('chinese-government-scholarship-programme-type-a-for-academic-2026')).toBeUndefined()
})

test('no program publishes a placeholder Timeline guide item', () => {
  for (const program of programs) {
    for (const item of program.guide.timeline) {
      expect(item.trim().toLowerCase(), program.programId).not.toBe('timeline')
    }
    for (const item of program.guide.steps) {
      expect(item.trim().toLowerCase(), program.programId).not.toBe('apply')
    }
  }
})

test('no cycle places results before its deadline', () => {
  for (const program of programs) {
    for (const cycle of program.cycles) {
      const { deadline, resultsDate } = cycle.dates
      if (deadline && resultsDate) {
        expect(
          resultsDate >= deadline,
          `${program.programId}/${cycle.cycleId} results ${resultsDate} before deadline ${deadline}`,
        ).toBe(true)
      }
    }
  }
})

test('no cycle has duplicate cycle ids', () => {
  for (const program of programs) {
    const ids = program.cycles.map((cycle) => cycle.cycleId)
    expect(new Set(ids).size, program.programId).toBe(ids.length)
  }
})

test('the merged duplicate program files are gone', () => {
  for (const id of [
    'federal-commission-for-scholarships-for-foreign-students-fcs-2026',
    'funding-knight-hennessy-scholars-at-stanford-university-2026',
    'gates-cambridge-trust-bill-melinda-gates-foundation',
  ]) {
    expect(existsSync(path.join(process.cwd(), 'src/data/programs', `${id}.json`))).toBe(false)
    expect(byId(id)).toBeUndefined()
  }
  expect(byId('state-secretariat-for-education-research-and-innovation-seri')).toBeDefined()
  expect(byId('knight-hennessy-scholars-stanford')).toBeDefined()
  expect(byId('gates-cambridge-scholarship')).toBeDefined()
})

test('no cycle repeats another cycle payload on the same program', () => {
  for (const program of programs) {
    const seen = new Set<string>()
    for (const cycle of program.cycles) {
      const key = JSON.stringify({ dates: cycle.dates, apply: cycle.apply })
      expect(seen.has(key), `${program.programId}/${cycle.cycleId}`).toBe(false)
      seen.add(key)
    }
  }
})

test('no undated cycle from a past year is still open or upcoming', () => {
  const currentYear = new Date().getFullYear()
  for (const program of programs) {
    for (const cycle of program.cycles) {
      if (cycle.dates.deadline !== null || cycle.dates.opens !== null) continue
      const year = Number(/(?:19|20)\d{2}/.exec(cycle.label)?.[0] ?? '')
      if (year > 0 && year < currentYear) {
        expect(cycle.status, `${program.programId}/${cycle.cycleId}`).toBe('closed')
      }
    }
  }
})
