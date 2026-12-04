import { gzipSync } from 'node:zlib'
import { expect, test } from 'vitest'
import {
  CLIENT_INDEX_FIELDS,
  toClientIndexEntry,
  toIndexEntry,
} from '../../src/lib/filters'
import { loadPrograms } from '../../src/lib/data'

test('the client index carries only the fields the browser reads', () => {
  const entry = toClientIndexEntry(toIndexEntry(loadPrograms()[0]!))
  expect(Object.keys(entry).sort()).toEqual([...CLIENT_INDEX_FIELDS].sort())
  expect(entry).not.toHaveProperty('applicantStages')
  expect(entry).not.toHaveProperty('sourceCount')
  expect(entry).not.toHaveProperty('lastChecked')
})

test('the shipped client index stays under 8 KB gzipped', () => {
  const entries = loadPrograms().map((program) => toClientIndexEntry(toIndexEntry(program)))
  const bytes = gzipSync(Buffer.from(JSON.stringify(entries))).byteLength
  expect(bytes).toBeLessThan(8 * 1024)
})

test('2,000-listing client index stays under 120 KB gzipped', () => {
  const base = loadPrograms().map((program) => toClientIndexEntry(toIndexEntry(program)))
  const entries = Array.from({ length: 2000 }, (_, i) => ({
    ...base[i % base.length]!,
    programId: `p-${i}`,
  }))
  expect(gzipSync(Buffer.from(JSON.stringify(entries))).byteLength).toBeLessThan(120 * 1024)
})
