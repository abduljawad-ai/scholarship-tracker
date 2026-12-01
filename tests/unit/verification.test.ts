import { expect, test } from 'vitest'
import { applyText, cardBadge } from '../../src/lib/verification'
import { toIndexEntry } from '../../src/lib/filters'
import { loadPrograms } from '../../src/lib/data'

const base = loadPrograms()[0]!

test('an unverified card shows the unverified badge, not Active/Closed', () => {
  const badge = cardBadge(toIndexEntry({ ...base, verification: 'unverified' }))
  expect(badge.label).toBe('Unverified')
  expect(badge.tone).toBe('unverified')
  expect(badge.unverified).toBe(true)
})

test('a verified active card stays verified', () => {
  const badge = cardBadge(toIndexEntry({ ...base, verification: 'verified' }))
  expect(badge.unverified).toBe(false)
  expect(['Active', 'Closed']).toContain(badge.label)
})

test('a lead is never marked active or closed', () => {
  const entry = toIndexEntry(base)
  const badge = cardBadge({ ...entry, kind: 'lead' })
  expect(badge.label).toBe('Unverified')
  expect(badge.tone).toBe('unverified')
  expect(badge.unverified).toBe(false)
})

test('apply text frames the risk only when unverified', () => {
  expect(applyText('2027 intake', true)).toMatch(/at your own risk/i)
  expect(applyText('2027 intake', false)).not.toMatch(/at your own risk/i)
})
