import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { torontoScraper } from '../../scripts/pipeline/scrapers/toronto'
import type { Observation, ResearchSeed } from '../../scripts/pipeline/agent/types'
import type { ScrapeContext } from '../../scripts/pipeline/scrapers/types'

const PAGE_URL = 'https://future.utoronto.ca/pearson-scholarships'
const SEED: ResearchSeed = {
  seedId: 'utoronto-lester-b-pearson-scholarship',
  programId: 'utoronto-lester-b-pearson-scholarship',
  title: 'Lester B. Pearson International Student Scholarships',
  provider: 'University of Toronto',
  country: 'Canada',
  officialUrl: PAGE_URL,
  officialHosts: ['utoronto.ca'],
  pageUrls: [PAGE_URL],
}
function page(text: string): Observation {
  return { url: PAGE_URL, finalUrl: PAGE_URL, status: 200, title: null, text, truncated: false, hash: 'h' }
}
function context(text: string): ScrapeContext {
  return { seed: SEED, pages: [page(text)], today: '2026-12-22', existing: null, warnings: [], fetch: async () => { throw new Error('no fetch') } }
}

describe('torontoScraper', () => {
  test('reads the four-year award, eligibility, 2026 deadlines and timeline', async () => {
    const text = readFileSync(new URL('../fixtures/scrapers/toronto/pearson.txt', import.meta.url), 'utf8')
    const result = await torontoScraper.scrape(context(text))
    expect(result).not.toBeNull()
    const { draft, support } = result!
    expect(draft.fundedLevels).toEqual(['bachelor'])
    expect(draft.funding.otherBenefits).toEqual(['tuition', 'books', 'incidental fees', 'full residence support for four years'])
    expect(draft.guide.timeline.length).toBe(3)
    expect(draft.cycles[0]!.label).toBe('2027')
    expect(draft.cycles[0]!.dates.opens).toBe('2026-07-06')
    expect(draft.cycles[0]!.dates.deadline).toBe('2026-11-06')
    expect(draft.eligibility.other.length).toBe(5)
    expect(support.some((f) => f.field === 'cycles[0].dates.deadline')).toBe(true)
  })

  test('returns null on an unrelated page', async () => {
    await expect(torontoScraper.scrape(context('Some other page about scholarships.'))).resolves.toBeNull()
  })
})
