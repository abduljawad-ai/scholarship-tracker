import { expect, test } from 'vitest'
import {
  buildVerifierExcerpt,
  normalizeText,
  normalizeUrl,
  quoteAppearsIn,
} from '../../scripts/pipeline/text'

test('normalizeText folds smart quotes and dashes and collapses whitespace', () => {
  expect(normalizeText('“Applications close” — 3\u00a0November\n2027.')).toBe(
    'applications close - 3 november 2027.',
  )
})

test('quoteAppearsIn matches across line breaks and smart quotes', () => {
  const source = 'Applications close on 3 November\n2027. Apply early.'

  expect(quoteAppearsIn('3 November 2027', source)).toBe(true)
  expect(quoteAppearsIn('“3 November 2027”', source)).toBe(true)
  expect(quoteAppearsIn('3 November   2027', source)).toBe(true)
  expect(quoteAppearsIn('4 November 2027', source)).toBe(false)
  expect(quoteAppearsIn('', source)).toBe(false)
})

test('normalizeUrl lowercases the host and strips fragments and trailing slashes', () => {
  expect(normalizeUrl('https://WWW.Example.com/Path/#frag')).toBe(
    'https://www.example.com/Path',
  )
  expect(normalizeUrl('https://example.com/')).toBe('https://example.com')
  expect(normalizeUrl('https://example.com/a/?x=1#top')).toBe('https://example.com/a/?x=1')
  expect(normalizeUrl('https://example.com/a/#top')).toBe('https://example.com/a')
})

test('the verifier excerpt keeps a quote near the end of a long page', () => {
  const quote = 'Applications close on 3 November 2027.'
  const text = 'a'.repeat(50_000) + ` ${quote} ` + 'b'.repeat(10_000)

  const excerpt = buildVerifierExcerpt(text, [quote])

  expect(excerpt).toContain(quote)
  expect(excerpt.length).toBeLessThanOrEqual(40_000)
})

test('the verifier excerpt keeps two separated quotes when both windows fit', () => {
  const first = 'Applications open on 1 August 2027.'
  const second = 'Applications close on 3 November 2027.'
  const text = `${first}${'x'.repeat(30_000)}${second}`

  const excerpt = buildVerifierExcerpt(text, [first, second])

  expect(excerpt).toContain(first)
  expect(excerpt).toContain(second)
})

test('the verifier excerpt falls back to the head when the quote is absent', () => {
  const text = 'y'.repeat(50_000)
  expect(buildVerifierExcerpt(text, ['not on the page'])).toBe(text.slice(0, 40_000))
})
