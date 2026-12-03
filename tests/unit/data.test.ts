// tests/unit/data.test.ts
import { expect, test } from 'vitest'
import { activePrograms, archivedPrograms, isActive, loadPrograms, nextCycle } from '../../src/lib/data'
import { deriveCycleStatus, todayInPakistan } from '../../src/lib/cycle-status'

test('loads and validates all seed programs', () => {
  const programs = loadPrograms()
  expect(programs.length).toBeGreaterThan(0)
  expect(new Set(programs.map(p => p.programId)).size).toBe(programs.length)
})

test('multi-cycle program is active and nextCycle picks the live cycle', () => {
  const erasmus = loadPrograms().find(p => p.programId === 'erasmus-mundus-joint-masters')!
  expect(isActive(erasmus)).toBe(true)
  expect(nextCycle(erasmus)!.status).toBe('upcoming')
})

test('every seed cycle status matches its dates when the dates decide', () => {
  for (const program of loadPrograms()) {
    for (const cycle of program.cycles) {
      if (cycle.status === 'archived') continue
      // An explicit closure from the provider is final: publish.ts keeps it
      // even when the stored dates look open, so a stale date can never
      // reopen a cycle the page has closed. Dates only decide the rest.
      if (cycle.status === 'closed') continue
      // Check each program against the day it was last published; a fixed
      // calendar date would go stale as soon as a deadline passes. The
      // pipeline derives status in Pakistan time, so slicing the UTC
      // timestamp would be a day behind for runs published after midnight.
      const publishedOn = todayInPakistan(new Date(program.lastUpdated))
      const derived = deriveCycleStatus(cycle.dates, publishedOn)
      if (derived === null) continue
      expect(derived, `${program.programId}/${cycle.cycleId}`).toBe(cycle.status)
    }
  }
})

test('archived-only program is not active', () => {
  const programs = loadPrograms().map(p => ({
    ...p,
    cycles: p.cycles.map(c => ({ ...c, status: 'closed' as const })),
  }))
  expect(activePrograms(programs)).toHaveLength(0)
  expect(archivedPrograms(programs)).toHaveLength(programs.length)
})

test('nextCycle ignores closed cycles', () => {
  const p = loadPrograms().find(p => p.programId === 'erasmus-mundus-joint-masters')!
  const cycle = nextCycle(p)!
  expect(cycle.status).not.toBe('closed')
})

test('nextCycle prefers an open cycle over an upcoming one', () => {
  // HEC lists the upcoming intake first in the array; the open intake is the
  // one a student can act on now, so it must win.
  const p = loadPrograms().find(p => p.programId === 'hec-need-based')!
  expect(nextCycle(p)!.status).toBe('open')
})
