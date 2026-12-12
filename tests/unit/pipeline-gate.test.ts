import { expect, test } from 'vitest'
import { dateQuoteFitsField, stripUnsupported } from '../../scripts/pipeline/gate'
import type { ProgramDraft, SupportFact } from '../../scripts/pipeline/agent/types'

function draft(
  deadline: string | null,
  dates: Partial<ProgramDraft['cycles'][number]['dates']> = {},
): ProgramDraft {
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
        dates: { opens: null, deadline, resultsDate: null, studyStart: null, ...dates },
        apply: { url: null, portalName: null, fee: null },
      },
    ],
    sources: [],
  }
}

const fact = (
  quote: string,
  field = 'cycles[0].dates.deadline',
  value = '2027-11-03',
  sourceUrl = 'https://example.org/a',
): SupportFact => ({ field, value, quote, sourceUrl })

test('a closing sentence is kept as a deadline', () => {
  expect(dateQuoteFitsField('deadline', 'Applications close on 3 November 2027.')).toBe(true)
})

test('a range is a deadline without the word', () => {
  expect(dateQuoteFitsField('deadline', 'Open from 7 October 2026 to 15 December 2026')).toBe(true)
})

test('an opening sentence is not a deadline', () => {
  expect(dateQuoteFitsField('deadline', 'Applications are open starting August 20, 2026.')).toBe(false)
})

test('a neutral date sentence is kept as a deadline', () => {
  expect(dateQuoteFitsField('deadline', 'Application Dates: 10 January – 20 February 2026')).toBe(true)
})

test('a closing sentence is not an opens date', () => {
  expect(dateQuoteFitsField('opens', 'Applications close on 3 November 2027.')).toBe(false)
  expect(dateQuoteFitsField('opens', 'Applications open on 1 August 2027.')).toBe(true)
})

test('a closing-only sentence is not a result or a study start', () => {
  expect(dateQuoteFitsField('resultsDate', 'Applications close on 3 November 2027.')).toBe(false)
  expect(dateQuoteFitsField('studyStart', 'Applications close on 3 November 2027.')).toBe(false)
})

test('a results sentence with the word outcome is kept', () => {
  expect(
    dateQuoteFitsField(
      'resultsDate',
      'Applicants can expect to hear the outcome of their applications by July 2027.',
    ),
  ).toBe(true)
})

test('a study-start sentence is kept even when the same sentence closes the window', () => {
  expect(
    dateQuoteFitsField(
      'studyStart',
      'Applications close on 3 November 2026; classes begin on 5 January 2027.',
    ),
  ).toBe(true)
  expect(dateQuoteFitsField('studyStart', 'Commencement of studies: 13 September 2026.')).toBe(true)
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

test('a closing date does not survive as a study start', () => {
  const out = stripUnsupported(
    draft(null, { studyStart: '2027-11-03' }),
    [fact('Applications close on 3 November 2027.', 'cycles[0].dates.studyStart')],
  )
  expect(out.cycles[0]?.dates.studyStart).toBeNull()
})

test('a study-start date survives as a study start', () => {
  const out = stripUnsupported(
    draft(null, { studyStart: '2026-09-13' }),
    [
      fact(
        'Commencement of studies: 13 September 2026.',
        'cycles[0].dates.studyStart',
        '2026-09-13',
      ),
    ],
  )
  expect(out.cycles[0]?.dates.studyStart).toBe('2026-09-13')
})
