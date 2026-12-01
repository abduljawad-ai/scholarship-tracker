import { describe, expect, test } from 'vitest'
import { extractImageScholarship, extractImageText } from '../../scripts/pipeline/extract-image'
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
      evidence: [],
    },
  ],
  guide: { steps: [], documents: [], tips: [], timeline: [] },
}

function routerMock(extraction: unknown = EXTRACTION): Router {
  return {
    available: () => ['gemini'],
    complete: async (request) => {
      if (request.task === 'extract-image') {
        return { text: JSON.stringify(extraction), providerId: 'gemini', model: 'test' }
      }
      throw new Error(`unexpected task ${request.task}`)
    },
  }
}

const promptsDir = 'pipeline/prompts'

describe('extractImageScholarship', () => {
  test('reads an image and returns its facts', async () => {
    const result = await extractImageScholarship({
      source: SOURCE,
      snapshot: imageSnapshot(),
      promptsDir,
      router: routerMock(),
      today: TODAY,
    })

    expect(result.extraction.pageKind).toBe('program')
    expect(result.extraction.cycles[0]!.dates.deadline).toBe('2027-11-03')
    expect(result.extraction.cycles[0]!.apply.url).toBe('https://www.example.edu/apply')
    expect(result.warnings).toEqual([])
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

    const result = await extractImageScholarship({
      source: SOURCE,
      snapshot: imageSnapshot(),
      promptsDir,
      router: routerMock(implausible),
      today: TODAY,
    })

    expect(result.extraction.cycles[0]!.dates.deadline).toBeNull()
    expect(result.warnings.some((w) => w.includes('implausible deadline'))).toBe(true)
  })

  test('drops a non-HTTPS apply URL read from the image', async () => {
    const insecure = {
      ...EXTRACTION,
      cycles: [
        {
          ...EXTRACTION.cycles[0]!,
          apply: { url: 'http://www.example.edu/apply', portalName: null, fee: null },
        },
      ],
    }

    const result = await extractImageScholarship({
      source: SOURCE,
      snapshot: imageSnapshot(),
      promptsDir,
      router: routerMock(insecure),
      today: TODAY,
    })

    expect(result.extraction.cycles[0]!.apply.url).toBeNull()
    expect(result.warnings.some((w) => w.includes('non-HTTPS'))).toBe(true)
  })

  test('a non-program image returns unknown without throwing', async () => {
    const unknown = { pageKind: 'unknown', cycles: [], guide: null }

    const result = await extractImageScholarship({
      source: SOURCE,
      snapshot: imageSnapshot(),
      promptsDir,
      router: routerMock(unknown),
      today: TODAY,
    })

    expect(result.extraction.pageKind).toBe('unknown')
  })
})

describe('extractImageText', () => {
  test('renders an image as readable text for the agent', async () => {
    const withQuote = {
      ...EXTRACTION,
      cycles: [
        {
          ...EXTRACTION.cycles[0]!,
          evidence: [
            { field: 'deadline', quote: 'Deadline: 15 January 2027', sourceUrl: PAGE_URL },
          ],
        },
      ],
    }

    const result = await extractImageText({
      source: SOURCE,
      snapshot: imageSnapshot(),
      promptsDir,
      router: routerMock(withQuote),
      today: TODAY,
    })

    expect(result.text).toContain('Deadline: 15 January 2027')
    expect(result.text).toContain('2027-11-03')
    expect(result.warnings).toEqual([])
  })

  test('an unreadable image returns empty text and a warning', async () => {
    const router: Router = {
      available: () => ['gemini'],
      complete: async () => ({ text: 'not json', providerId: 'gemini', model: 'test' }),
    }

    const result = await extractImageText({
      source: SOURCE,
      snapshot: imageSnapshot(),
      promptsDir,
      router,
      today: TODAY,
    })

    expect(result.text).toBe('')
    expect(result.warnings.some((w) => w.includes('Image read failed'))).toBe(true)
  })
})