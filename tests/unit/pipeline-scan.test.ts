import { describe, expect, test } from 'vitest'
import { buildDateShortlist, hasRange, renderShortlist, shortlistDates } from '../../scripts/pipeline/scan'

const LUMS = [
  'NOP Summer Coaching Session',
  'Important Dates',
  'The NOP Summer Coaching Session Application process 2027-28 is expected to run according to the usual timelines',
  'Nov. 15th, 2026 NOP Online Application Opens edit',
  'Feb. 23rd, 2027 Deadline to Submit NOP Online Application edit',
  'Mar. 24th, 2027 Merit List Announced',
].join('\n')

test('keeps a table-row deadline the packer loses', () => {
  const units = shortlistDates(LUMS)
  const hit = units.find((unit) => unit.text.includes('Feb. 23rd, 2027'))
  expect(hit).toBeDefined()
  expect(hit?.hasDate).toBe(true)
  expect(hit?.hasClosing).toBe(true)
})

test('finds a date that sits deep in a long line', () => {
  const filler = 'filler word '.repeat(900)
  const text = `${filler}Applications close on 3 November 2027.`
  const units = shortlistDates(text)
  expect(units.length).toBeGreaterThan(0)
  expect(units[0]?.hasDate).toBe(true)
  expect(units[0]?.hasClosing).toBe(true)
})

test('every unit is a verbatim slice of the page', () => {
  const filler = 'filler word '.repeat(900)
  const text = `${filler}Applications close on 3 November 2027.\nDeadline: 4 April 2027`
  for (const unit of shortlistDates(text)) {
    expect(text.includes(unit.text)).toBe(true)
  }
})

test('an opening sentence is not a closing sentence', () => {
  const units = shortlistDates('Applications are open starting August 20, 2026.')
  expect(units[0]?.hasOpening).toBe(true)
  expect(units[0]?.hasClosing).toBe(false)
})

test('a range is recognised without the word deadline', () => {
  expect(hasRange('The form will be open from 7 October 2026 to 15 December 2026')).toBe(true)
  expect(hasRange('Applications are open starting August 20, 2026')).toBe(false)
})

test('closing statements rank above date-only ones', () => {
  const text = ['Exams begin 5 March 2027', 'Deadline: 1 February 2027'].join('\n')
  const units = shortlistDates(text)
  expect(units[0]?.text).toContain('Deadline')
})

test('respects the limit', () => {
  const text = Array.from({ length: 50 }, (_, i) => `Deadline ${i + 1}: 1 January 2027`).join('\n')
  expect(shortlistDates(text, 30)).toHaveLength(30)
})

test('a page with no date and no closing word yields nothing', () => {
  expect(shortlistDates('Welcome to our university. Learn about our history.')).toHaveLength(0)
})

test('renders numbered lines for a prompt', () => {
  const rendered = renderShortlist(shortlistDates('Applications close on 3 November 2027.'))
  expect(rendered.startsWith('[1] ')).toBe(true)
})

describe('buildDateShortlist', () => {
  test('caps the whole session at 30 units across pages', () => {
    const pages = [
      { url: 'https://a.example/page', text: Array.from({ length: 20 }, (_, i) => `Deadline ${i}: 1 January 2027`).join('\n') },
      { url: 'https://b.example/page', text: Array.from({ length: 20 }, (_, i) => `Deadline ${i}: 2 February 2027`).join('\n') },
    ]
    const rendered = buildDateShortlist(pages, 30)
    expect(rendered.match(/^\[\d+\]/gm)).toHaveLength(30)
  })

  test('a closing sentence wins a place over a dated non-closing one', () => {
    const pages = [
      { url: 'https://a.example/page', text: Array.from({ length: 30 }, (_, i) => `Open day ${i} on 5 March 2027`).join('\n') },
      { url: 'https://b.example/page', text: 'Applications close on 3 November 2027.' },
    ]
    const rendered = buildDateShortlist(pages, 30)
    expect(rendered).toContain('Applications close on 3 November 2027.')
  })

  test('groups by page and numbers every line once', () => {
    const pages = [
      { url: 'https://a.example/page', text: 'Deadline: 1 February 2027' },
      { url: 'https://b.example/page', text: 'Applications close on 3 November 2027.' },
    ]
    const rendered = buildDateShortlist(pages)
    expect(rendered).toContain('--- https://a.example/page ---')
    expect(rendered).toContain('--- https://b.example/page ---')
    expect(rendered).toContain('[1] Deadline: 1 February 2027')
    expect(rendered).toContain('[2] Applications close on 3 November 2027.')
  })

  test('every line is a verbatim slice of its page', () => {
    const pages = [
      { url: 'https://a.example/page', text: 'NOP opens Nov. 15th, 2026\nDeadline to Submit Feb. 23rd, 2027' },
    ]
    for (const line of buildDateShortlist(pages).split('\n')) {
      const match = /^\[\d+\] (.*)$/.exec(line)
      if (match) expect(pages[0]!.text.includes(match[1]!)).toBe(true)
    }
  })

  test('a page with no date sentence contributes nothing', () => {
    expect(buildDateShortlist([{ url: 'https://a.example/page', text: 'Welcome.' }])).toBe('')
  })
})
