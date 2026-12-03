import { expect, test } from 'vitest'
import { applyText, cardBadge } from '../../src/lib/verification'
import { toIndexEntry } from '../../src/lib/filters'
import { loadPrograms } from '../../src/lib/data'

const entries = loadPrograms().map(toIndexEntry)

test('an unverified card shows the unverified badge, not Open/Upcoming/Closed', () => {
  const base = loadPrograms()[0]!
  const badge = cardBadge(toIndexEntry({ ...base, verification: 'unverified' }))
  expect(badge.label).toBe('Unverified')
  expect(badge.tone).toBe('unverified')
  expect(badge.unverified).toBe(true)
})

test('an open card says Open, never Active', () => {
  const open = entries.find((e) => e.cycleStatus === 'open' && e.verification === 'verified')!
  const badge = cardBadge(open)
  expect(badge.label).toBe('Open')
  expect(badge.tone).toBe('verified')
  expect(badge.unverified).toBe(false)
})

test('an upcoming card says Upcoming and uses the provisional tone', () => {
  const upcoming = entries.find(
    (e) => e.cycleStatus === 'upcoming' && e.verification === 'verified',
  )!
  const badge = cardBadge(upcoming)
  expect(badge.label).toBe('Upcoming')
  expect(badge.tone).toBe('provisional')
  expect(badge.unverified).toBe(false)
})

test('a closed card says Closed', () => {
  const closed = entries.find((e) => e.status === 'archived')!
  const badge = cardBadge(closed)
  expect(badge.label).toBe('Closed')
  expect(badge.tone).toBe('closed')
})

test('a lead is never marked open, upcoming or closed', () => {
  const entry = toIndexEntry(loadPrograms()[0]!)
  const badge = cardBadge({ ...entry, kind: 'lead' })
  expect(badge.label).toBe('Unverified')
  expect(badge.tone).toBe('unverified')
  expect(badge.unverified).toBe(false)
})

test('apply text frames the risk only when unverified', () => {
  expect(applyText('2027 intake', true)).toMatch(/at your own risk/i)
  expect(applyText('2027 intake', false)).not.toMatch(/at your own risk/i)
})
