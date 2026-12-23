import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { polandScraper } from '../../scripts/pipeline/scrapers/poland'
import type { Observation, ResearchSeed } from '../../scripts/pipeline/agent/types'
import type { ScrapeContext } from '../../scripts/pipeline/scrapers/types'

const PAGE_URL = 'https://nawa.gov.pl/en/students/foreign-students/the-banach-scholarship-programme'
const SEED: ResearchSeed = {
  seedId: 'poland-nawa-banach-scholarship',
  programId: 'poland-nawa-banach-scholarship',
  title: 'Stefan Banach Scholarship Programme',
  provider: 'Polish National Agency for Academic Exchange (NAWA)',
  country: 'Poland',
  officialUrl: PAGE_URL,
  officialHosts: ['nawa.gov.pl'],
  pageUrls: [PAGE_URL],
}
function page(text: string): Observation {
  return { url: PAGE_URL, finalUrl: PAGE_URL, status: 200, title: null, text, truncated: false, hash: 'h' }
}
function context(text: string): ScrapeContext {
  return { seed: SEED, pages: [page(text)], today: '2026-12-22', existing: null, warnings: [], fetch: async () => { throw new Error('no fetch') } }
}

describe('polandScraper', () => {
  test('reads the PLN 2,500 stipend, benefits and country scope', async () => {
    const text = readFileSync(new URL('../fixtures/scrapers/poland/banach.txt', import.meta.url), 'utf8')
    const result = await polandScraper.scrape(context(text))
    expect(result).not.toBeNull()
    const { draft, support } = result!
    expect(draft.funding.monthlyStipend).toBe(2500)
    expect(draft.funding.currency).toBe('PLN')
    expect(draft.funding.otherBenefits.length).toBe(6)
    expect(draft.eligibility.other.length).toBe(2)
    expect(draft.details?.length).toBe(2)
    expect(support.some((f) => f.field === 'funding.monthlyStipend')).toBe(true)
  })

  test('returns null on an unrelated page', async () => {
    await expect(polandScraper.scrape(context('Some other page about scholarships.'))).resolves.toBeNull()
  })
})
