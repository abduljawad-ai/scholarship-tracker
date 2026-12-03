import { expect, test } from 'vitest'
import { applyReason, applySummary, canApply } from '../../src/lib/apply'
import type { Cycle } from '../../src/lib/schema'

function cycle(overrides: Partial<Cycle> = {}): Cycle {
  return {
    cycleId: '2027',
    label: '2027 intake',
    dates: { opens: null, deadline: null, resultsDate: null, studyStart: null },
    status: 'open',
    apply: { url: 'https://example.org/apply/', portalName: null, fee: null },
    ...overrides,
  }
}

test('an open or upcoming cycle with an apply URL can apply', () => {
  expect(canApply(cycle())).toBe(true)
  expect(canApply(cycle({ status: 'upcoming' }))).toBe(true)
})

test('a closed or archived cycle cannot apply', () => {
  expect(canApply(cycle({ status: 'closed' }))).toBe(false)
  expect(canApply(cycle({ status: 'archived' }))).toBe(false)
})

test('a missing apply URL cannot apply', () => {
  expect(
    canApply(cycle({ apply: { url: null, portalName: null, fee: null } })),
  ).toBe(false)
})

test('applyReason explains a closed cycle and a missing URL', () => {
  expect(applyReason(cycle({ status: 'closed' }))).toBe('Applications are closed for this cycle.')
  expect(
    applyReason(cycle({ apply: { url: null, portalName: null, fee: null } })),
  ).toBe('No application link listed — check official page.')
  expect(applyReason(cycle())).toBe('')
})

test('an open cycle reads "Open now", never "Upcoming"', () => {
  expect(applySummary(cycle())).toEqual({
    answer: 'Open now',
    note: 'Apply on the official portal',
  })
})

test('an upcoming cycle names the opening date, not "Open now"', () => {
  expect(
    applySummary(
      cycle({ status: 'upcoming', dates: { opens: '2027-08-01', deadline: null, resultsDate: null, studyStart: null } }),
    ),
  ).toEqual({
    answer: 'Opens 01 Aug 2027',
    note: 'Apply on the official portal when it opens',
  })
})

test('an upcoming cycle with no opening date says "Not open yet"', () => {
  expect(applySummary(cycle({ status: 'upcoming' })).answer).toBe('Not open yet')
})

test('a closed cycle is Closed even when a URL is stored', () => {
  expect(applySummary(cycle({ status: 'closed' }))).toEqual({
    answer: 'Closed',
    note: 'No applications this cycle',
  })
})

test('an open cycle with no URL explains the missing link', () => {
  expect(
    applySummary(cycle({ apply: { url: null, portalName: null, fee: null } })),
  ).toEqual({
    answer: 'No apply link',
    note: 'No application link listed — check official page.',
  })
})
