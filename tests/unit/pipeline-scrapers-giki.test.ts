import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { gikiScraper } from '../../scripts/pipeline/scrapers/giki'
import type { Observation, ResearchSeed } from '../../scripts/pipeline/agent/types'
import type { ScrapeContext } from '../../scripts/pipeline/scrapers/types'

const PAGE_URL = 'https://giki.edu.pk/admissions/admissions-undergraduates/scholarships-fa/'
const SEED: ResearchSeed = {
  seedId: 'giki-undergraduate-scholarships',
  programId: 'ghulam-ishaq-khan-institute-of-engineering-sciences-and-tech',
  title: 'GIKI Undergraduate Scholarships and Financial Assistance',
  provider: 'Ghulam Ishaq Khan Institute of Engineering Sciences and Technology',
  country: 'Pakistan',
  officialUrl: PAGE_URL,
  officialHosts: ['giki.edu.pk'],
  pageUrls: [PAGE_URL],
}
function page(text: string): Observation {
  return { url: PAGE_URL, finalUrl: PAGE_URL, status: 200, title: null, text, truncated: false, hash: 'h' }
}
function context(text: string): ScrapeContext {
  return { seed: SEED, pages: [page(text)], today: '2026-12-22', existing: null, warnings: [], fetch: async () => { throw new Error('no fetch') } }
}

describe('gikiScraper', () => {
  test('reads the 2025-26 scholarships page', async () => {
    const text = readFileSync(new URL('../fixtures/scrapers/giki/scholarships.txt', import.meta.url), 'utf8')
    const result = await gikiScraper.scrape(context(text))
    expect(result).not.toBeNull()
    const { draft, support } = result!
    expect(draft.fundedLevels).toEqual(['bachelor'])
    expect(draft.applicantStages).toEqual(['intermediate'])
    expect(draft.cycles[0]!.label).toBe('2025-26')
    expect(draft.funding.type).toBe('partial')
    expect(draft.funding.otherBenefits.join(' ')).toMatch(/Interest-free loan/)
    expect(draft.eligibility.other.join(' ')).toMatch(/sponsor confirmation/)
    expect(support.some((f) => f.field === 'cycles[0].label' && /2025-26/.test(f.quote))).toBe(true)
  })

  test('returns null on an unrelated page', async () => {
    await expect(gikiScraper.scrape(context('GIKI home page.'))).resolves.toBeNull()
  })
})
