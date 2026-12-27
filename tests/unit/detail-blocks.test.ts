import { expect, test } from 'vitest'
import { coerceDetailBlocks, isRenderable, normalizeDetailBlocks } from '../../src/lib/details'
import { DetailBlockSchema } from '../../src/lib/schema'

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

test('natural field names classify into the same views', () => {
  expect(
    normalizeDetailBlocks([
      { id: 'note', title: 'Stipend note', description: 'Paid in two instalments.' },
      { heading: 'Steps', steps: ['Create an account', 'Upload documents'] },
      { type: 'facts', title: 'At a glance', facts: [{ label: 'Seats', value: 12 }] },
    ]),
  ).toEqual([
    { type: 'paragraph', heading: 'Stipend note', text: 'Paid in two instalments.' },
    {
      type: 'bullets',
      heading: 'Steps',
      items: ['Create an account', 'Upload documents'],
      ordered: true,
    },
    { type: 'key-values', heading: 'At a glance', rows: [['Seats', '12']] },
  ])
})

test('object-row tables derive their columns when omitted', () => {
  expect(
    normalizeDetailBlocks([
      {
        heading: 'Quotas',
        rows: [
          { province: 'Sindh', seats: 3 },
          { province: 'Punjab', seats: 5 },
        ],
      },
    ]),
  ).toEqual([
    {
      type: 'table',
      heading: 'Quotas',
      columns: ['Province', 'Seats'],
      rows: [
        ['Sindh', '3'],
        ['Punjab', '5'],
      ],
    },
  ])
})

test('a status or priority list becomes a levels block', () => {
  expect(
    normalizeDetailBlocks([
      {
        type: 'bullets',
        heading: 'Documents',
        items: [
          { label: 'CNIC', status: 'needed' },
          { label: 'Police certificate', status: 'less needed' },
          { label: 'Passport photos', status: 'not required' },
        ],
      },
      {
        heading: 'Checks',
        items: [{ name: 'Age limit confirmed', priority: 'not confirmed' }],
      },
    ]),
  ).toEqual([
    {
      type: 'levels',
      heading: 'Documents',
      items: [
        { label: 'CNIC', level: 'needed', tone: 'open' },
        { label: 'Police certificate', level: 'less-needed', tone: 'soon' },
        { label: 'Passport photos', level: 'not-needed', tone: 'shut' },
      ],
    },
    {
      type: 'levels',
      heading: 'Checks',
      items: [{ label: 'Age limit confirmed', level: 'not-confirmed', tone: 'soon' }],
    },
  ])
})

test('coercion drops per-fact source proof and keeps strict shapes', () => {
  const blocks = coerceDetailBlocks([
    { type: 'paragraph', text: 'Drop me', sourceUrl: 'https://example.com' },
    { type: 'paragraph', text: 'Drop me too', quote: 'A quote' },
    { type: 'paragraph', text: 'Keep me' },
    { type: 'bullets', items: ['One', 'Two'], ordered: false },
    {
      type: 'levels',
      heading: 'Documents',
      items: [{ label: 'CNIC', level: 'needed', tone: 'open' }],
    },
  ])

  expect(blocks).toEqual([
    { type: 'paragraph', text: 'Keep me' },
    { type: 'bullets', items: ['One', 'Two'] },
    {
      type: 'levels',
      heading: 'Documents',
      items: [{ label: 'CNIC', level: 'needed', tone: 'open' }],
    },
  ])
  expect(blocks.every((block) => DetailBlockSchema.safeParse(block).success)).toBe(true)
})
