import { expect, test } from 'vitest'
import { deadlineQuoteIsPlausible, stripUnsupported } from '../../scripts/pipeline/gate'
import type { ProgramDraft, SupportFact } from '../../scripts/pipeline/agent/types'

function draft(deadline: string | null): ProgramDraft {
  return {
    title: 'Example',
    provider: 'Example',
    providerType: 'gov',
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
      type: null,
      tuitionCovered: null,
      monthlyStipend: null,
      currency: null,
      otherBenefits: [],
    },
    guide: { steps: [], documents: [], tips: [], timeline: [] },
    cycles: [
      {
        label: null,
        status: null,
        dates: { opens: null, deadline, resultsDate: null, studyStart: null },
        apply: { url: null, portalName: null, fee: null },
      },
    ],
    sources: [],
  }
}

const fact = (quote: string, sourceUrl = 'https://example.org/a'): SupportFact => ({
  field: 'cycles[0].dates.deadline',
  value: '2027-11-03',
  quote,
  sourceUrl,
})

test('a closing sentence is kept', () => {
  expect(deadlineQuoteIsPlausible('Applications close on 3 November 2027.')).toBe(true)
})

test('a range is a deadline without the word', () => {
  expect(deadlineQuoteIsPlausible('Open from 7 October 2026 to 15 December 2026')).toBe(true)
})

test('an opening sentence is not a deadline', () => {
  expect(deadlineQuoteIsPlausible('Applications are open starting August 20, 2026.')).toBe(false)
})

test('a neutral date sentence is kept', () => {
  expect(deadlineQuoteIsPlausible('Application Dates: 10 January – 20 February 2026')).toBe(true)
})

test('an opening quote clears the deadline', () => {
  const out = stripUnsupported(draft('2026-08-20'), [
    fact('Applications are open starting August 20, 2026.'),
  ])
  expect(out.cycles[0]?.dates.deadline).toBeNull()
})

test('a closing quote keeps the deadline', () => {
  const out = stripUnsupported(draft('2027-11-03'), [fact('Applications close on 3 November 2027.')])
  expect(out.cycles[0]?.dates.deadline).toBe('2027-11-03')
})

test('an unsupported deadline is still cleared', () => {
  const out = stripUnsupported(draft('2027-11-03'), [])
  expect(out.cycles[0]?.dates.deadline).toBeNull()
})
