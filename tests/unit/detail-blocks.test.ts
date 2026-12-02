import { expect, test } from 'vitest'
import { isRenderable, normalizeDetailBlocks } from '../../src/lib/details'

test('known types render, unknown skipped', () => {
  expect(isRenderable({ type: 'heading', heading: 'x' })).toBe(true)
  expect(isRenderable({ type: 'bullets', items: ['a'] })).toBe(true)
  expect(isRenderable({ type: 'chart' } as never)).toBe(false)
})

test('empty or null details render nothing', () => {
  expect(isRenderable(null)).toBe(false)
  expect(isRenderable(undefined)).toBe(false)
  expect(normalizeDetailBlocks(null)).toEqual([])
  expect(normalizeDetailBlocks([])).toEqual([])
})

test('known blocks keep their shape', () => {
  expect(
    normalizeDetailBlocks([
      { type: 'heading', heading: 'Seats' },
      { type: 'paragraph', text: 'Twelve places.' },
      { type: 'bullets', items: ['CNIC', 'Transcript'], ordered: true },
      { type: 'key-values', rows: [['Seats', '12']] },
      { type: 'table', columns: ['Year', 'Places'], rows: [['2027', '12']] },
    ]),
  ).toEqual([
    { type: 'heading', heading: 'Seats' },
    { type: 'paragraph', text: 'Twelve places.' },
    { type: 'bullets', items: ['CNIC', 'Transcript'], ordered: true },
    { type: 'key-values', rows: [['Seats', '12']] },
    { type: 'table', columns: ['Year', 'Places'], rows: [['2027', '12']] },
  ])
})

test('a future timeline block degrades to key-values', () => {
  expect(
    normalizeDetailBlocks([
      { type: 'timeline', heading: 'Selection', events: ['Shortlist', 'Interview'] },
    ]),
  ).toEqual([
    { type: 'key-values', heading: 'Selection', rows: [['Events', 'Shortlist, Interview']] },
  ])
})

test('plain strings and string arrays render as prose', () => {
  expect(normalizeDetailBlocks(['A plain fact'])).toEqual([
    { type: 'paragraph', text: 'A plain fact' },
  ])
  expect(normalizeDetailBlocks([['One', 'Two']])).toEqual([
    { type: 'bullets', items: ['One', 'Two'], ordered: false },
  ])
})

test('unknown objects humanise their scalar keys and drop empty values', () => {
  expect(
    normalizeDetailBlocks([
      {
        type: 'quota',
        heading: 'Seats by province',
        seats: 12,
        study_start: 'September',
        openTo: ['Sindh', 'Punjab'],
        notes: '',
        empty: null,
        nested: { a: 1 },
        sourceUrl: 'https://example.com',
        quote: 'extra',
      },
    ]),
  ).toEqual([
    {
      type: 'key-values',
      heading: 'Seats by province',
      rows: [
        ['Seats', '12'],
        ['Study start', 'September'],
        ['Open to', 'Sindh, Punjab'],
      ],
    },
  ])
})

test('empty or invalid entries are dropped', () => {
  expect(normalizeDetailBlocks([{ type: 'paragraph' }, {}, '  ', null, 42])).toEqual([])
})

test('table rows are normalised to the column count', () => {
  expect(
    normalizeDetailBlocks([
      { type: 'table', columns: ['Year', 'Places'], rows: [['2027'], ['2028', '14', 'extra']] },
    ]),
  ).toEqual([
    { type: 'table', columns: ['Year', 'Places'], rows: [['2027', ''], ['2028', '14']] },
  ])
})
