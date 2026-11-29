import { describe, expect, test } from 'vitest'
import { extractImageScholarship } from '../../scripts/pipeline/extract-image'
import type { PageSnapshot, Router, SourceConfig } from '../../scripts/pipeline/types'

const TODAY = '2026-11-29'
const PAGE_URL = 'https://www.example.edu/scholarships/poster'

const SOURCE: SourceConfig = {
  sourceId: 'example',
  programId: 'example-program',
  provider: 'Example University',
  officialHosts: ['example.edu'],
  pageUrls: [PAGE_URL],
  indexUrls: [],
  discovery: false,
  archived: false,
  mode: 'extract',
}

// A 1x1 PNG. The provider is mocked, so the bytes only need to be present.
const PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='

function imageSnapshot(overrides: Partial<PageSnapshot> = {}): PageSnapshot {
  return {
    url: PAGE_URL,
    finalUrl: PAGE_URL,
    status: 200,
    contentType: 'image/png',
    hash: 'img-hash',
    text: '',
    image: { mimeType: 'image/png', data: PNG_BASE64 },
    ...overrides,
  }
}

const EXTRACTION = {
  pageKind: 'program',
  cycles: [
    {
      label: '2027 intake',
      status: null,
      dates: { opens: null, deadline: '2027-11-03', resultsDate: null, studyStart: null },
      apply: { url: 'https://www.example.edu/apply', portalName: null, fee: null },
      evidence: [
        { field: 'deadline', quote: 'Last date to apply: 3 November 2027', sourceUrl: PAGE_URL },
        { field: 'applyUrl', quote: 'Apply at https://www.example.edu/apply', sourceUrl: PAGE_URL },
      ],
    },
  ],
  guide: { steps: [], documents: [], tips: [], timeline: [] },
}

function routerMock(options: { agree?: boolean; verifyImageAvailable?: boolean } = {}): Router {
  const agree = options.agree ?? true
  const verifyAvailable = options.verifyImageAvailable ?? true
  return {
    available: (task) => {
      if (task === 'verify-image') return verifyAvailable ? ['gemini'] : []
      return ['gemini']
    },
    complete: async (request) => {
      if (request.task === 'extract-image') {
        return { text: JSON.stringify(EXTRACTION), providerId: 'gemini', model: 'test' }
      }
      // verify-image
      const quote = request.user.includes('Field: applyUrl')
        ? 'Apply at https://www.example.edu/apply'
        : 'Last date to apply: 3 November 2027'
      return {
        text: JSON.stringify({ agreed: agree, quote: agree ? quote : null, reason: agree ? 'ok' : 'no' }),
        providerId: 'gemini',
        model: 'test',
      }
    },
  }
}

const promptsDir = 'pipeline/prompts'

describe('extractImageScholarship', () => {
  test('reads an image and confirms core fields with a second vision model', async () => {
    const result = await extractImageScholarship({
      source: SOURCE,
      snapshot: imageSnapshot(),
      promptsDir,
      router: routerMock(),
      today: TODAY,
    })

    expect(result.extraction.pageKind).toBe('program')
    expect(result.extraction.cycles[0]!.dates.deadline).toBe('2027-11-03')
    expect(result.verifiedFields.has('deadline')).toBe(true)
    expect(result.verifiedFields.has('applyUrl')).toBe(true)
    expect(result.warnings).toEqual([])
  })

  test('a fact the second model will not confirm stays unverified', async () => {
    const result = await extractImageScholarship({
      source: SOURCE,
      snapshot: imageSnapshot(),
      promptsDir,
      router: routerMock({ agree: false }),
      today: TODAY,
    })

    expect(result.verifiedFields.size).toBe(0)
    expect(result.warnings.some((w) => w.includes('did not confirm'))).toBe(true)
  })

  test('drops an implausible deadline read from the image', async () => {
    const implausible = {
      ...EXTRACTION,
      cycles: [
        {
          ...EXTRACTION.cycles[0]!,
          dates: { opens: null, deadline: '1999-01-01', resultsDate: null, studyStart: null },
        },
      ],
    }
    const router: Router = {
      available: () => ['gemini'],
      complete: async (request) => {
        if (request.task === 'extract-image') {
          return { text: JSON.stringify(implausible), providerId: 'gemini', model: 'test' }
        }
        return { text: JSON.stringify({ agreed: true, quote: 'x', reason: 'ok' }), providerId: 'gemini', model: 'test' }
      },
    }

    const result = await extractImageScholarship({
      source: SOURCE,
      snapshot: imageSnapshot(),
      promptsDir,
      router,
      today: TODAY,
    })

    expect(result.extraction.cycles[0]!.dates.deadline).toBeNull()
    expect(result.warnings.some((w) => w.includes('implausible deadline'))).toBe(true)
  })

  test('warns, but does not fail, when no second vision provider is available', async () => {
    const result = await extractImageScholarship({
      source: SOURCE,
      snapshot: imageSnapshot(),
      promptsDir,
      router: routerMock({ verifyImageAvailable: false }),
      today: TODAY,
    })

    expect(result.extraction.cycles).toHaveLength(1)
    expect(result.verifiedFields.size).toBe(0)
    expect(result.warnings.some((w) => w.includes('No second vision provider'))).toBe(true)
  })

  test('a non-program image returns unknown without throwing', async () => {
    const unknown = { pageKind: 'unknown', cycles: [], guide: null }
    const router: Router = {
      available: () => ['gemini'],
      complete: async () => ({ text: JSON.stringify(unknown), providerId: 'gemini', model: 'test' }),
    }

    const result = await extractImageScholarship({
      source: SOURCE,
      snapshot: imageSnapshot(),
      promptsDir,
      router,
      today: TODAY,
    })

    expect(result.extraction.pageKind).toBe('unknown')
    expect(result.verifiedFields.size).toBe(0)
  })
})