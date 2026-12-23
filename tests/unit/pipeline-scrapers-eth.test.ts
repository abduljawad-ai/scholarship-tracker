import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { ethScraper } from '../../scripts/pipeline/scrapers/eth'
import type { Observation, ResearchSeed } from '../../scripts/pipeline/agent/types'
import type { ScrapeContext } from '../../scripts/pipeline/scrapers/types'

const PAGE_URL = 'https://ethz.ch/students/en/studies/financial/scholarships/excellencescholarship.html'
const SEED: ResearchSeed = {
  seedId: 'eth-zurich-excellence-scholarship-esop',
  programId: 'eth-zurich-excellence-scholarship-esop',
  title: 'Excellence Scholarship & Opportunity Programme (ESOP)',
  provider: 'ETH Zurich',
  country: 'Switzerland',
  officialUrl: PAGE_URL,
  officialHosts: ['ethz.ch'],
  pageUrls: [PAGE_URL],
}
function page(text: string): Observation {
  return { url: PAGE_URL, finalUrl: PAGE_URL, status: 200, title: null, text, truncated: false, hash: 'h' }
}
function context(text: string): ScrapeContext {
  return { seed: SEED, pages: [page(text)], today: '2026-12-22', existing: null, warnings: [], fetch: async () => { throw new Error('no fetch') } }
}

describe('ethScraper', () => {
  test('reads the November 2026 window, Master scope, funding and documents', async () => {
    const text = readFileSync(new URL('../fixtures/scrapers/eth/esop.txt', import.meta.url), 'utf8')
    const result = await ethScraper.scrape(context(text))
    expect(result).not.toBeNull()
    const { draft, support } = result!
    expect(draft.fundedLevels).toEqual(['master'])
    expect(draft.cycles[0]!.label).toBe('2027/28')
    expect(draft.cycles[0]!.dates.opens).toBe('2026-11-01')
    expect(draft.cycles[0]!.dates.deadline).toBe('2026-11-30')
    expect(draft.funding.type).toBe('fully-funded')
    expect(draft.funding.currency).toBe('CHF')
    expect(draft.eligibility.minMarks).toMatch(/top 10%/)
    expect(draft.guide.documents.length).toBe(2)
    expect(support.some((f) => f.field === 'cycles[0].dates.deadline')).toBe(true)
  })

  test('returns null on an unrelated page', async () => {
    await expect(ethScraper.scrape(context('Some other page about scholarships.'))).resolves.toBeNull()
  })
})
