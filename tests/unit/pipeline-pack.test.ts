import { expect, test } from 'vitest'
import { packPages, packText } from '../../scripts/pipeline/pack'

const URL_A = 'https://example.edu/scholarship'
const URL_B = 'https://example.edu/eligibility'

test('a deadline near the end of a long page survives and comes first', () => {
  const text =
    'a'.repeat(60_000) +
    ' Application deadline: 15 January 2027. ' +
    'b'.repeat(5_000)

  const packed = packPages([{ url: URL_A, text }], {
    totalChars: 8_000,
    pageChars: 2_000,
  })

  expect(packed.text).toContain('15 January 2027')
  expect(packed.deadlineFirst).toBe(true)
  expect(packed.text.indexOf('15 January 2027')).toBeLessThan(2_000)
})

test('a page with no decision term falls back to its head', () => {
  const text = 'HEAD'.repeat(2_000)

  const packed = packText(text, 2_000)

  expect(packed.text.startsWith('HEADHEAD')).toBe(true)
  expect(packed.text.length).toBe(2_000)
  expect(packed.windows).toBe(0)
})

test('the total pack never exceeds its cap and keeps the deadline page first', () => {
  const eligibility = `Eligibility: ${'e'.repeat(8_000)}`
  const deadline = `${'d'.repeat(8_000)} The last date to apply is 6 January 2027.`

  const packed = packPages(
    [
      { url: URL_B, text: eligibility },
      { url: URL_A, text: deadline },
    ],
    { totalChars: 8_000, pageChars: 2_000 },
  )

  expect(packed.text.length).toBeLessThanOrEqual(8_000)
  expect(packed.deadlineFirst).toBe(true)
  expect(packed.text.startsWith(`--- ${URL_A} ---`)).toBe(true)
  expect(packed.text).toContain('6 January 2027')
})

test('a short page with a deadline is marked as a deadline page', () => {
  const packed = packPages(
    [{ url: URL_A, text: 'Deadline: 6 January 2027.' }],
    { totalChars: 8_000, pageChars: 2_000 },
  )

  expect(packed.deadlineFirst).toBe(true)
  expect(packed.text).toContain('6 January 2027')
})

test('adjacent windows merge instead of repeating the same paragraph', () => {
  const text = `${'x'.repeat(500)} deadline: 6 January 2027. apply by the same date. ${'y'.repeat(3_000)}`

  const packed = packText(text, 2_000)

  expect(packed.text).toContain('6 January 2027')
  expect(packed.text.match(/6 January 2027/g)?.length).toBe(1)
})
