// tests/unit/filters.test.ts
import { expect, test } from 'vitest'
import { filterIndex, sortIndex, sortGrouped, toIndexEntry, toIndexEntryFromLead } from '../../src/lib/filters'
import { loadPrograms } from '../../src/lib/data'

const entries = loadPrograms().map(toIndexEntry)
const now = new Date('2026-11-27T00:00:00Z')

test('level filter keeps matching programs', () => {
  const out = filterIndex(entries, { query: '', level: 'master', currentLevel: 'master', eligibleOnly: false, funding: 'all', deadlineWindow: 'all', status: 'all' }, now)
  expect(out.length).toBeGreaterThan(0)
  expect(out.every(e => e.fundedLevels.includes('master'))).toBe(true)
})

test('eligible-only never returns archived entries', () => {
  const out = filterIndex(entries, { query: '', level: 'all', currentLevel: 'master', eligibleOnly: true, funding: 'all', deadlineWindow: 'all', status: 'all' }, now)
  expect(out.every(e => e.status === 'active')).toBe(true)
})

test('eligible-only uses the precomputed likelyEligibleFor list', () => {
  const out = filterIndex(entries, { query: '', level: 'all', currentLevel: 'bachelor', eligibleOnly: true, funding: 'all', deadlineWindow: 'all', status: 'all' }, now)
  expect(out.every(e => e.likelyEligibleFor.includes('bachelor'))).toBe(true)
})

test('search is case-insensitive across title and provider', () => {
  const out = filterIndex(entries, { query: 'CHEVENING', level: 'all', currentLevel: 'master', eligibleOnly: false, funding: 'all', deadlineWindow: 'all', status: 'all' }, now)
  expect(out.some(e => e.programId === 'chevening-pakistan')).toBe(true)
})

test('deadline sort puts nulls last', () => {
  const out = sortIndex(entries, 'deadline')
  const firstNull = out.findIndex(e => e.nextDeadline === null)
  if (firstNull !== -1) {
    expect(out.slice(firstNull).every(e => e.nextDeadline === null)).toBe(true)
  }
})

test('newest sort orders by firstSeen descending', () => {
  const out = sortIndex(entries, 'newest')
  for (let i = 1; i < out.length; i++) {
    expect(out[i - 1].firstSeen >= out[i].firstSeen).toBe(true)
  }
})

test('deadline window only matches verified deadlines', () => {
  const out = filterIndex(entries, { query: '', level: 'all', currentLevel: 'master', eligibleOnly: false, funding: 'all', deadlineWindow: '90', status: 'all' }, now)
  expect(out.every(e => e.deadlineVerified && e.nextDeadline !== null)).toBe(true)
})

test('empty filters return an empty list, not a crash', () => {
  const out = filterIndex(entries, { query: 'zzzz-no-match', level: 'all', currentLevel: 'master', eligibleOnly: false, funding: 'all', deadlineWindow: 'all', status: 'all' }, now)
  expect(out).toEqual([])
})

test('country filter matches the exact country', () => {
  const out = filterIndex(entries, { query: '', level: 'all', country: 'Germany', currentLevel: 'bachelor', eligibleOnly: false, funding: 'all', deadlineWindow: 'all', status: 'all' }, now)
  expect(out.map(e => e.programId)).toEqual(['daad-epos'])
})

test('partial funding matches the HEC need-based program', () => {
  const out = filterIndex(entries, { query: '', level: 'all', currentLevel: 'bachelor', eligibleOnly: false, funding: 'partial', deadlineWindow: 'all', status: 'all' }, now)
  expect(out.map(e => e.programId)).toEqual(['hec-need-based'])
})

test('a closed program has lifecycle closed', () => {
  const closed = entries.find((e) => e.status === 'archived')
  expect(closed?.lifecycle).toBe('closed')
  expect(entries.find((e) => e.status === 'active')?.lifecycle).toBe('active')
})

test('a lead entry has kind lead and unknown lifecycle', () => {
  const lead = toIndexEntryFromLead({
    leadId: 'x', title: 'Some Scheme', provider: 'A Body', country: null,
    sourceUrl: 'https://example.org/x', foundVia: 'search',
    firstSeenAt: '2026-11-01T00:00:00.000Z', lastChecked: '2026-11-29',
    status: 'lead', rejectionReason: null,
    trust: { score: 30, band: 'third-party', assessedAt: '2026-11-29T00:00:00.000Z', factors: [] },
    evidence: [], promotedTo: null,
  })
  expect(lead.kind).toBe('lead')
  expect(lead.lifecycle).toBe('unknown')
  expect(lead.status).toBe('archived') // leads sort into the "unverified" group, after active
})

test('none current level + eligibleOnly does not filter out entries', () => {
  const out = filterIndex(entries, { query: '', level: 'all', currentLevel: 'none', eligibleOnly: true, funding: 'all', deadlineWindow: 'all', status: 'all' }, now)
  expect(out.length).toBe(entries.length)
})

test('sortGrouped keeps active before leads before closed', () => {
  const lead = toIndexEntryFromLead({
    leadId: 'z-lead', title: 'Z Lead', provider: 'B', country: null,
    sourceUrl: 'https://example.org/z', foundVia: 'search',
    firstSeenAt: '2026-11-01T00:00:00.000Z', lastChecked: '2026-11-29',
    status: 'lead', rejectionReason: null,
    trust: { score: 30, band: 'third-party', assessedAt: '2026-11-29T00:00:00.000Z', factors: [] },
    evidence: [], promotedTo: null,
  })
  const active = entries.find((e) => e.lifecycle === 'active')!
  const closed = entries.find((e) => e.lifecycle === 'closed')!
  const grouped = sortGrouped([closed, lead, active], 'newest')
  expect(grouped.map((e) => e.kind + ':' + e.lifecycle)).toEqual([
    'program:active', 'lead:unknown', 'program:closed',
  ])
})

test('trust filter partitions entries and matches the card label', () => {
  const base = { query: '', level: 'all' as const, currentLevel: 'none' as const, eligibleOnly: false, funding: 'all' as const, deadlineWindow: 'all' as const, status: 'all' as const }
  const verified = filterIndex(entries, { ...base, trust: 'verified' }, now)
  const provisional = filterIndex(entries, { ...base, trust: 'provisional' }, now)
  const unverified = filterIndex(entries, { ...base, trust: 'unverified' }, now)
  expect(verified.every((e) => e.trustLabel === 'Verified')).toBe(true)
  expect(provisional.every((e) => e.trustLabel === 'Provisional')).toBe(true)
  expect(unverified.every((e) => e.trustLabel === 'Unverified')).toBe(true)
  expect(verified.length + provisional.length + unverified.length).toBe(entries.length)
})
