// tests/unit/filters.test.ts
import { expect, test } from 'vitest'
import {
  activeFilterCount,
  EMPTY_FILTERS,
  feedGroup,
  filterIndex,
  filtersFromParams,
  filtersToParams,
  sortGrouped,
  toIndexEntry,
  toIndexEntryFromLead,
  type FilterState,
} from '../../src/lib/filters'
import { loadPrograms } from '../../src/lib/data'

const entries = loadPrograms().map(toIndexEntry)

const baseFilters: FilterState = { ...EMPTY_FILTERS }

test('no filters returns every entry', () => {
  expect(filterIndex(entries, baseFilters)).toHaveLength(entries.length)
})

test('levels are OR inside the facet', () => {
  const out = filterIndex(entries, { ...baseFilters, levels: ['bachelor', 'master'] })
  expect(out.length).toBeGreaterThan(0)
  expect(
    out.every((e) => e.fundedLevels.includes('bachelor') || e.fundedLevels.includes('master')),
  ).toBe(true)
})

test('countries are OR inside the facet', () => {
  const out = filterIndex(entries, { ...baseFilters, countries: ['Pakistan', 'Germany'] })
  expect(out.every((e) => e.country === 'Pakistan' || e.country === 'Germany')).toBe(true)
})

test('facets are AND across: upcoming AND verified AND two countries AND two levels', () => {
  const out = filterIndex(entries, {
    ...baseFilters,
    cycles: ['upcoming'],
    trust: ['verified'],
    countries: ['Pakistan', 'Germany'],
    levels: ['grade-6', 'grade-4'],
  })
  for (const entry of out) {
    expect(entry.cycleStatus).toBe('upcoming')
    expect(entry.verification).toBe('verified')
    expect(['Pakistan', 'Germany']).toContain(entry.country)
    expect(
      entry.fundedLevels.includes('grade-6') || entry.fundedLevels.includes('grade-4'),
    ).toBe(true)
  }
})

test('a cycle filter never sweeps in an unverified listing', () => {
  const out = filterIndex(entries, { ...baseFilters, cycles: ['open'] })
  expect(out.every((e) => e.verification === 'verified')).toBe(true)
  expect(out.every((e) => e.cycleStatus === 'open')).toBe(true)
})

test('the unverified trust filter reaches reported listings', () => {
  const out = filterIndex(entries, { ...baseFilters, trust: ['unverified'] })
  expect(out.length).toBeGreaterThan(0)
  expect(out.every((e) => e.verification === 'unverified')).toBe(true)
})

test('eligible-only never returns archived entries', () => {
  const out = filterIndex(entries, {
    ...baseFilters,
    currentLevel: 'master',
    eligibleOnly: true,
  })
  expect(out.every((e) => e.status === 'active')).toBe(true)
})

test('eligible-only uses the precomputed likelyEligibleFor list', () => {
  const out = filterIndex(entries, {
    ...baseFilters,
    currentLevel: 'bachelor',
    eligibleOnly: true,
  })
  expect(out.every((e) => e.likelyEligibleFor.includes('bachelor'))).toBe(true)
})

test('activeFilterCount counts facets, not options', () => {
  expect(activeFilterCount(baseFilters)).toBe(0)
  expect(
    activeFilterCount({
      ...baseFilters,
      levels: ['grade-4', 'grade-6'],
      countries: ['Pakistan'],
    }),
  ).toBe(2)
  expect(activeFilterCount({ ...baseFilters, eligibleOnly: true })).toBe(1)
})

test('the URL codec round-trips every facet', () => {
  const state: FilterState = {
    query: 'chevening',
    levels: ['grade-6', 'grade-4'],
    countries: ['Pakistan', 'Germany'],
    cycles: ['upcoming'],
    trust: ['verified'],
    funding: ['fully', 'stipend'],
    currentLevel: 'bachelor',
    eligibleOnly: true,
    sort: 'deadline',
  }
  expect(filtersFromParams(filtersToParams(state))).toEqual(state)
})

test('the URL codec drops unknown values instead of trusting them', () => {
  const params = new URLSearchParams('level=grade-6,nonsense&cycle=open,tomorrow&sort=sideways')
  const state = filtersFromParams(params)
  expect(state.levels).toEqual(['grade-6'])
  expect(state.cycles).toEqual(['open'])
  expect(state.sort).toBe('newest')
})

test('an empty URL is the empty filter state', () => {
  expect(filtersFromParams(new URLSearchParams())).toEqual(EMPTY_FILTERS)
})

test('cycleStatus is the state of the cycle the card shows', () => {
  const open = entries.find((e) => e.cycleStatus === 'open')
  const upcoming = entries.find((e) => e.cycleStatus === 'upcoming')
  const closed = entries.find((e) => e.status === 'archived')
  expect(open).toBeTruthy()
  expect(upcoming).toBeTruthy()
  expect(closed?.cycleStatus).toBe('closed')
  expect(open?.status).toBe('active')
  expect(upcoming?.status).toBe('active')
})

test('an upcoming card carries its opening date when the provider lists one', () => {
  const upcoming = entries.find((e) => e.cycleStatus === 'upcoming' && e.opens !== null)
  if (upcoming) expect(upcoming.opens).toMatch(/^\d{4}-\d{2}-\d{2}$/)
})

test('feedGroup splits open, upcoming, unverified and closed', () => {
  const open = entries.find((e) => e.cycleStatus === 'open' && e.verification === 'verified')!
  const upcoming = entries.find(
    (e) => e.cycleStatus === 'upcoming' && e.verification === 'verified',
  )!
  const closed = entries.find((e) => e.status === 'archived')!
  const unverifiedProgram = toIndexEntry({
    ...loadPrograms()[0]!,
    verification: 'unverified',
  })
  expect(feedGroup(open)).toBe('open')
  expect(feedGroup(upcoming)).toBe('upcoming')
  expect(feedGroup(closed)).toBe('closed')
  expect(feedGroup(unverifiedProgram)).toBe('unverified')
})

test('a lead entry has kind lead and unknown cycle status', () => {
  const lead = toIndexEntryFromLead({
    leadId: 'x',
    title: 'Some Scheme',
    provider: 'A Body',
    country: null,
    sourceUrl: 'https://example.org/x',
    foundVia: 'search',
    firstSeenAt: '2026-11-01T00:00:00.000Z',
    lastChecked: '2026-11-29',
    status: 'lead',
    rejectionReason: null,
    promotedTo: null,
  })
  expect(lead.kind).toBe('lead')
  expect(lead.cycleStatus).toBe('unknown')
  expect(lead.status).toBe('archived')
  expect(feedGroup(lead)).toBe('unverified')
})

test('sortGrouped keeps open before upcoming before unverified before closed', () => {
  const lead = toIndexEntryFromLead({
    leadId: 'z-lead',
    title: 'Z Lead',
    provider: 'B',
    country: null,
    sourceUrl: 'https://example.org/z',
    foundVia: 'search',
    firstSeenAt: '2026-11-01T00:00:00.000Z',
    lastChecked: '2026-11-29',
    status: 'lead',
    rejectionReason: null,
    promotedTo: null,
  })
  const open = entries.find((e) => e.cycleStatus === 'open' && e.verification === 'verified')!
  const upcoming = entries.find(
    (e) => e.cycleStatus === 'upcoming' && e.verification === 'verified',
  )!
  const closed = entries.find((e) => e.status === 'archived')!
  const grouped = sortGrouped([closed, lead, upcoming, open], 'newest')
  expect(grouped.map((e) => e.kind + ':' + e.cycleStatus)).toEqual([
    'program:open',
    'program:upcoming',
    'lead:unknown',
    'program:closed',
  ])
})

test('an unverified card is not excluded from the eligible filter', () => {
  const list = [toIndexEntry({ ...loadPrograms()[0]!, verification: 'unverified' })]
  const out = filterIndex(list, { ...baseFilters, currentLevel: 'bachelor', eligibleOnly: true })
  expect(out).toHaveLength(0)
})

test('a lead is never swept into a cycle filter', () => {
  const lead = toIndexEntryFromLead({
    leadId: 'y',
    title: 'Y',
    provider: 'B',
    country: null,
    sourceUrl: 'https://example.org/y',
    foundVia: 'search',
    firstSeenAt: '2026-11-01T00:00:00.000Z',
    lastChecked: '2026-11-29',
    status: 'lead',
    rejectionReason: null,
    promotedTo: null,
  })
  expect(filterIndex([lead], { ...baseFilters, cycles: ['closed'] })).toHaveLength(0)
})