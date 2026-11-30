import { expect, test, vi } from 'vitest'
import { loadConfig } from '../../scripts/pipeline/config'
import { verifyExtraction } from '../../scripts/pipeline/verify-extraction'
import type { FetchLike } from '../../scripts/pipeline/http'
import type { Extraction, PageSnapshot, Router, SourceConfig } from '../../scripts/pipeline/types'

const SOURCE: SourceConfig = {
  sourceId: 'example',
  programId: 'example-program',
  provider: 'Example Provider',
  officialHosts: ['example.org'],
  pageUrls: ['https://example.org/'],
  indexUrls: [],
  discovery: false,
  archived: false,
  mode: 'extract',
}

const SNAPSHOT: PageSnapshot = {
  url: 'https://example.org/',
  finalUrl: 'https://example.org/',
  status: 200,
  contentType: 'text/html',
  hash: 'fixture-hash',
  text: 'Applications close on 1 December 2027. Apply at https://example.org/apply/.',
}

const CONFIG = loadConfig({}, process.cwd())
const fakeFetchOk: FetchLike = async () => new Response(null, { status: 200 })

function extractionWithTwoCycles(): Extraction {
  const cycle = () => ({
    label: '2027/28 intake',
    status: null,
    dates: { opens: null, deadline: '2027-12-01', resultsDate: null, studyStart: null },
    apply: { url: 'https://example.org/apply/', portalName: null, fee: null },
    evidence: [
      {
        field: 'deadline' as const,
        quote: 'close on 1 December 2027',
        sourceUrl: 'https://example.org/',
      },
      {
        field: 'applyUrl' as const,
        quote: 'Apply at https://example.org/apply/',
        sourceUrl: 'https://example.org/',
      },
    ],
  })
  return { pageKind: 'program', cycles: [cycle(), cycle()], guide: null }
}

test('two cycles with deadlines and apply links use one verifier call', async () => {
  const complete = vi.fn(async () => ({
    text: JSON.stringify({
      results: [
        { id: 'deadline-0', agreed: true, quote: 'close on 1 December 2027', reason: 'stated' },
        { id: 'deadline-1', agreed: true, quote: 'close on 1 December 2027', reason: 'stated' },
        {
          id: 'applyUrl-0',
          agreed: true,
          quote: 'Apply at https://example.org/apply/',
          reason: 'linked',
        },
        {
          id: 'applyUrl-1',
          agreed: true,
          quote: 'Apply at https://example.org/apply/',
          reason: 'linked',
        },
      ],
    }),
    providerId: 'gemini' as const,
    model: 'test-model',
  }))
  const router: Router = { available: () => ['gemini'], complete }

  const verified = await verifyExtraction(
    router,
    SOURCE,
    SNAPSHOT,
    extractionWithTwoCycles(),
    ['groq'],
    CONFIG,
    '2026-11-30',
    fakeFetchOk,
  )

  expect(complete).toHaveBeenCalledTimes(1)
  expect(verified.verifiedFields.has('deadline')).toBe(true)
  expect(verified.verifiedFields.has('applyUrl')).toBe(true)
  expect(verified.warnings).toEqual([])
})

test('one disagreed deadline keeps the whole deadline field unverified', async () => {
  const complete = vi.fn(async () => ({
    text: JSON.stringify({
      results: [
        { id: 'deadline-0', agreed: true, quote: 'close on 1 December 2027', reason: 'stated' },
        { id: 'deadline-1', agreed: false, quote: null, reason: 'The page says a different date.' },
        {
          id: 'applyUrl-0',
          agreed: true,
          quote: 'Apply at https://example.org/apply/',
          reason: 'linked',
        },
        {
          id: 'applyUrl-1',
          agreed: true,
          quote: 'Apply at https://example.org/apply/',
          reason: 'linked',
        },
      ],
    }),
    providerId: 'gemini' as const,
    model: 'test-model',
  }))
  const router: Router = { available: () => ['gemini'], complete }

  const verified = await verifyExtraction(
    router,
    SOURCE,
    SNAPSHOT,
    extractionWithTwoCycles(),
    ['groq'],
    CONFIG,
    '2026-11-30',
    fakeFetchOk,
  )

  expect(verified.verifiedFields.has('deadline')).toBe(false)
  expect(verified.verifiedFields.has('applyUrl')).toBe(true)
  expect(verified.warnings).toContain('The page says a different date.')
})
