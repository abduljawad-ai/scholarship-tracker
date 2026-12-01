// tests/unit/filters.test.ts
import { expect, test } from 'vitest'
import {
  filterIndex,
  sortIndex,
  sortGrouped,
  toIndexEntry,
  toIndexEntryFromLead,
  type FilterState,
} from '../../src/lib/filters'
import { loadPrograms } from '../../src/lib/data'

const entries = loadPrograms().map(toIndexEntry)
const now = new Date('2026-11-27T00:00:00Z')

const baseFilters: FilterState = {
  query: '',
  level: 'all',
  currentLevel: 'none',
  eligibleOnly: false,
  funding: 'all',
  deadlineWindow: 'all',
  status: 'all',
  verification: 'all',
}

test('level filter keeps matching programs', () => {
  const out = filterIndex(entries, { ...baseFilters, level: 'master', currentLevel: 'master' }, now)
  expect(out.length).toBeGreaterThan(0)
  expect(out.every((e) => e.fundedLevels.includes('master'))).toBe(true)
})

test('eligible-only never returns archived entries', () => {
  const out = filterIndex(entries, { ...baseFilters, currentLevel: 'master', eligibleOnly: true }, now)
  expect(out.every((e) => e.status === 'active')).toBe(true)
})

test('eligible-only uses the precomputed likelyEligibleFor list', () => {
  const out = filterIndex(entries, { ...baseFilters, currentLevel: 'bachelor', eligibleOnly: true }, now)
  expect(out.every((e) => e.likelyEligibleFor.includes('bachelor'))).toBe(true)
})

test('search is case-insensitive across title and provider', () => {
  const out = filterIndex(entries, { ...baseFilters, query: 'CHEVENING' }, now)
  expect(out.some((e) => e.programId === 'chevening-pakistan')).toBe(true)
})

test('deadline sort puts nulls last', () => {
  const out = sortIndex(entries, 'deadline')
  const firstNull = out.findIndex((e) => e.nextDeadline === null)
  if (firstNull !== -1) {
    expect(out.slice(firstNull).every((e) => e.nextDeadline === null)).toBe(true)
  }
})

test('newest sort orders by firstSeen descending', () => {
  const out = sortIndex(entries, 'newest')
  for (let i = 1; i < out.length; i++) {
    expect(out[i - 1].firstSeen >= out[i].firstSeen).toBe(true)
  }
})

test('name sort orders titles alphabetically', () => {
  const out = sortIndex(entries, 'name')
  const titles = out.map((entry) => entry.title)
  const expected = [...titles].sort((a, b) =>
    a.localeCompare(b, undefined, { sensitivity: 'base' }),
  )
  expect(titles).toEqual(expected)
})

test('deadline window only matches entries with a listed deadline', () => {
  const out = filterIndex(entries, { ...baseFilters, deadlineWindow: '90' }, now)
  expect(out.every((e) => e.nextDeadline !== null)).toBe(true)
})

test('empty filters return an empty list, not a crash', () => {
  const out = filterIndex(entries, { ...baseFilters, query: 'zzzz-no-match' }, now)
  expect(out).toEqual([])
})

test('country filter matches the exact country', () => {
  const out = filterIndex(entries, { ...baseFilters, country: 'Germany', currentLevel: 'bachelor' }, now)
  expect(out.map((e) => e.programId)).toEqual(['daad-epos'])
})

test('partial funding matches exactly the partially funded programs', () => {
  const partial = entries
    .filter((e) => e.fundingType === 'partial')
    .map((e) => e.programId)
    .sort()
  const out = filterIndex(entries, { ...baseFilters, currentLevel: 'bachelor', funding: 'partial' }, now)
  expect(out.map((e) => e.programId).sort()).toEqual(partial)
})

test('a closed program has lifecycle closed', () => {
  const closed = entries.find((e) => e.status === 'archived')
  expect(closed?.lifecycle).toBe('closed')
  expect(entries.find((e) => e.status === 'active')?.lifecycle).toBe('active')
})

test('a lead entry has kind lead and unknown lifecycle', () => {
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
  expect(lead.lifecycle).toBe('unknown')
  expect(lead.status).toBe('archived') // leads sort into the "unconfirmed" group, after active
})

test('none current level + eligibleOnly does not filter out entries', () => {
  const out = filterIndex(entries, { ...baseFilters, eligibleOnly: true }, now)
  expect(out.length).toBe(entries.length)
})

test('sortGrouped keeps active before leads before closed', () => {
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
  const active = entries.find((e) => e.lifecycle === 'active')!
  const closed = entries.find((e) => e.lifecycle === 'closed')!
  const grouped = sortGrouped([closed, lead, active], 'newest')
  expect(grouped.map((e) => e.kind + ':' + e.lifecycle)).toEqual([
    'program:active',
    'lead:unknown',
    'program:closed',
  ])
})

test('there is no trust filter: the full filter state returns every entry', () => {
  const out = filterIndex(entries, baseFilters, new Date('2026-12-01'))
  expect(out).toHaveLength(entries.length)
})

test('the index entry has no trust label or deadline verification flag', () => {
  const entry = entries[0]!
  expect('trustLabel' in entry).toBe(false)
  expect('trust' in entry).toBe(false)
  expect('deadlineVerified' in entry).toBe(false)
  expect(entry.sourceCount).toBeGreaterThan(0)
})

test('toIndexEntry carries the verification flag', () => {
  const entry = toIndexEntry({ ...loadPrograms()[0]!, verification: 'unverified' })
  expect(entry.verification).toBe('unverified')
})

test('an unverified card is not excluded from the eligible filter', () => {
  const list = [toIndexEntry({ ...loadPrograms()[0]!, verification: 'unverified' })]
  expect(filterIndex(list, { ...baseFilters, eligibleOnly: true }, now).length).toBe(1)
})
