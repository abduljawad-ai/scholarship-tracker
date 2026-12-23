import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { pefScraper } from '../../scripts/pipeline/scrapers/pef'
import type { Observation, ResearchSeed } from '../../scripts/pipeline/agent/types'
import type { ScrapeContext } from '../../scripts/pipeline/scrapers/types'

const PAGE_URL = 'https://thepef.com/'
const SEED: ResearchSeed = {
  seedId: 'pef-financial-assistance',
  programId: 'professional-education-foundation-pef-pakistan',
  title: 'Professional Education Foundation (PEF) Scholarship',
  provider: 'Professional Education Foundation (PEF)',
  country: 'Pakistan',
  officialUrl: PAGE_URL,
  officialHosts: ['thepef.com'],
  pageUrls: [PAGE_URL],
}
function page(text: string): Observation {
  return { url: PAGE_URL, finalUrl: PAGE_URL, status: 200, title: null, text, truncated: false, hash: 'h' }
}
function context(text: string): ScrapeContext {
  return { seed: SEED, pages: [page(text)], today: '2026-12-22', existing: null, warnings: [], fetch: async () => { throw new Error('no fetch') } }
}

describe('pefScraper', () => {
  test('reads the eligibility, tuition credit and selection stages', async () => {
    const text = readFileSync(new URL('../fixtures/scrapers/pef/home.txt', import.meta.url), 'utf8')
    const result = await pefScraper.scrape(context(text))
    expect(result).not.toBeNull()
    const { draft, support } = result!
    expect(draft.applicantStages).toEqual(['intermediate'])
    expect(draft.eligibility.minMarks).toBe('65%')
    expect(draft.eligibility.other.join(' ')).toMatch(/75,000/)
    expect(draft.funding.type).toBe('tuition')
    expect(draft.funding.tuitionCovered).toBe(true)
    expect(draft.guide.steps).toEqual([
      'Institutional Admission',
      'Financial Verification',
      'Committee Review',
      'Direct Allocation',
      'Progress Monitoring',
    ])
    expect(support.some((f) => f.field === 'eligibility.minMarks' && /65% in HSc/.test(f.quote))).toBe(true)
  })

  test('returns null on an unrelated page', async () => {
    await expect(pefScraper.scrape(context('PEF home page.'))).resolves.toBeNull()
  })
})
