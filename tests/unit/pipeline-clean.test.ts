import { expect, test } from 'vitest'
import {
  cleanCycles,
  cleanGuideList,
  sanitizeCycleDates,
} from '../../scripts/pipeline/clean'
import type { Cycle } from '../../src/lib/schema'

const base: Cycle = {
  cycleId: '2027',
  label: '2027-2028',
  dates: { opens: '2026-09-01', deadline: '2027-01-01', resultsDate: null, studyStart: null },
  status: 'open',
  apply: { url: null, portalName: null, fee: null },
}

const empty = (cycleId: string, label = cycleId): Cycle => ({
  cycleId,
  label,
  dates: { opens: null, deadline: null, resultsDate: null, studyStart: null },
  status: 'upcoming',
  apply: { url: null, portalName: null, fee: null },
})

test('impossible date orders are cleared instead of published', () => {
  expect(
    sanitizeCycleDates({
      opens: '2027-02-01',
      deadline: '2027-03-01',
      resultsDate: '2027-01-15',
      studyStart: '2027-02-15',
    }),
  ).toEqual({
    opens: '2027-02-01',
    deadline: '2027-03-01',
    resultsDate: null,
    studyStart: null,
  })

  expect(
    sanitizeCycleDates({
      opens: '2027-05-01',
      deadline: '2027-04-01',
      resultsDate: '2027-06-01',
      studyStart: '2027-08-01',
    }),
  ).toEqual({
    opens: '2027-05-01',
    deadline: null,
    resultsDate: '2027-06-01',
    studyStart: '2027-08-01',
  })
})

test('old empty cycles are removed beside a real cycle', () => {
  const cycles = [base, empty('2024', '2024-2025'), empty('general', 'General')]
  expect(cleanCycles(cycles, '2026-12-26').map((cycle) => cycle.cycleId)).toEqual(['2027'])
})

test('a future empty intake is kept', () => {
  const cycles = [base, empty('2028', '2028-2029')]
  expect(cleanCycles(cycles, '2026-12-26').map((cycle) => cycle.cycleId)).toEqual([
    '2027',
    '2028',
  ])
})

test('duplicate cycle payloads collapse to one', () => {
  const duplicate = { ...base, cycleId: '2026', label: '2026-2027' }
  expect(cleanCycles([base, duplicate], '2026-12-26').map((cycle) => cycle.cycleId)).toEqual([
    '2027',
  ])
})

test('a generic apply holder moves its URL to the dated cycle and disappears', () => {
  const holder: Cycle = {
    ...empty('general', 'General'),
    apply: { url: 'https://example.org/apply', portalName: 'Portal', fee: null },
  }
  const cleaned = cleanCycles([base, holder], '2026-12-26')
  expect(cleaned).toHaveLength(1)
  expect(cleaned[0]!.cycleId).toBe('2027')
  expect(cleaned[0]!.apply.url).toBe('https://example.org/apply')
})

test('placeholder guide headings are not published as facts', () => {
  expect(cleanGuideList('steps', ['Apply', 'Submit the form', 'Apply'])).toEqual([
    'Submit the form',
  ])
  expect(cleanGuideList('timeline', ['Timeline', 'Results in June'])).toEqual([
    'Results in June',
  ])
  expect(cleanGuideList('documents', ['Documents:', 'CNIC', 'CNIC'])).toEqual(['CNIC'])
})
