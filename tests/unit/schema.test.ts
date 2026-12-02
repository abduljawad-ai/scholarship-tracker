import { expect, test } from 'vitest'
import { parseProgram } from '../../src/lib/schema'
import { readFileSync } from 'node:fs'

const seed = JSON.parse(readFileSync('src/data/programs/chevening-pakistan.json', 'utf8'))

test('valid seed program parses', () => {
  expect(parseProgram(seed).programId).toBe('chevening-pakistan')
})

test('programId must be a lowercase slug', () => {
  expect(() => parseProgram({ ...seed, programId: 'Bad ID' })).toThrow()
})

test('a program needs at least one cycle', () => {
  expect(() => parseProgram({ ...seed, cycles: [] })).toThrow()
})

test('a program without sources is rejected', () => {
  const bad = structuredClone(seed)
  delete bad.sources
  expect(() => parseProgram(bad)).toThrow()
})

test('a detail block with a sourceUrl is rejected', () => {
  expect(() =>
    parseProgram({
      ...seed,
      details: [{ type: 'paragraph', text: 'Apply online.', sourceUrl: 'https://x.edu/p' }],
    }),
  ).toThrow()
})

test('null deadline is allowed', () => {
  const ok = structuredClone(seed)
  ok.cycles[0].dates.deadline = null
  expect(parseProgram(ok).cycles[0].dates.deadline).toBeNull()
})

test('program without details has no details field', () => {
  // The seed is the live Chevening file, which does carry details now. Remove
  // them so the test still checks the absent case instead of the fixture.
  const withoutDetails = structuredClone(seed)
  delete withoutDetails.details
  const p = parseProgram(withoutDetails)
  expect(p.details ?? []).toEqual([])
})

test('program accepts typed detail blocks', () => {
  const p = parseProgram({
    ...seed,
    details: [
      { type: 'heading', heading: 'Seats' },
      { type: 'bullets', heading: 'Documents', items: ['CNIC', 'Transcript'] },
      { type: 'key-values', heading: 'Funding', rows: [['Stipend', 'PKR 3,500'], ['Currency', 'PKR']] },
      { type: 'table', heading: 'Districts', columns: ['District', 'Seats'], rows: [['Karachi', '10']] },
      { type: 'paragraph', heading: 'Note', text: 'Apply online.' },
    ],
  })
  expect(p.details).toHaveLength(5)
  expect(p.details![1]!.type).toBe('bullets')
})

test('a block with an unknown type is rejected', () => {
  expect(() => parseProgram({ ...seed, details: [{ type: 'chart' }] })).toThrow()
})

test('a bullets block requires items', () => {
  expect(() => parseProgram({ ...seed, details: [{ type: 'bullets', heading: 'x' }] })).toThrow()
})

test('a bullets block can be ordered for numbered steps', () => {
  const p = parseProgram({
    ...seed,
    details: [
      { type: 'bullets', heading: 'How to apply', items: ['Create an account', 'Upload documents'], ordered: true },
    ],
  })
  expect(p.details![0]).toMatchObject({ type: 'bullets', ordered: true })
})

test('a program with no verification field parses as verified', () => {
  const p = parseProgram(seed)
  expect(p.verification).toBe('verified')
  expect(p.grades).toEqual([])
})

test('an unverified school-grade program parses', () => {
  const p = parseProgram({ ...seed, verification: 'unverified', grades: ['Grade 3', 'Grade 5'] })
  expect(p.verification).toBe('unverified')
  expect(p.grades).toEqual(['Grade 3', 'Grade 5'])
})
