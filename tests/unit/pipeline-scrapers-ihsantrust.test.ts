import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { ihsanTrustScraper } from '../../scripts/pipeline/scrapers/ihsantrust'
import type { Observation, ResearchSeed } from '../../scripts/pipeline/agent/types'
import type { ScrapeContext } from '../../scripts/pipeline/scrapers/types'

const PAGE_URL = 'https://ihsantrust.org/'
const SEED: ResearchSeed = {
  seedId: 'ihsan-trust-student-financial-assistance',
  programId: 'ihsan-trust-pakistan',
  title: 'Ihsan Trust Qarz-e-Hasna',
  provider: 'Ihsan Trust',
  country: 'Pakistan',
  officialUrl: PAGE_URL,
  officialHosts: ['ihsantrust.org'],
  pageUrls: [PAGE_URL],
}
function page(text: string): Observation {
  return { url: PAGE_URL, finalUrl: PAGE_URL, status: 200, title: null, text, truncated: false, hash: 'h' }
}
function context(text: string): ScrapeContext {
  return { seed: SEED, pages: [page(text)], today: '2026-12-22', existing: null, warnings: [], fetch: async () => { throw new Error('no fetch') } }
}

describe('ihsanTrustScraper', () => {
  test('reads the interest-free loan description', async () => {
    const text = readFileSync(new URL('../fixtures/scrapers/ihsantrust/home.txt', import.meta.url), 'utf8')
    const result = await ihsanTrustScraper.scrape(context(text))
    expect(result).not.toBeNull()
    const { draft, support } = result!
    expect(draft.eligibility.other.join(' ')).toMatch(/universities and professional bodies/i)
    expect(draft.funding.otherBenefits).toEqual(['Interest-free educational loan'])
    expect(draft.cycles[0]!.dates.deadline).toBeNull()
    expect(support.some((f) => f.field === 'funding.otherBenefits' && /interest free educational loan/.test(f.quote))).toBe(true)
  })

  test('returns null on an unrelated page', async () => {
    await expect(ihsanTrustScraper.scrape(context('Ihsan Trust home page.'))).resolves.toBeNull()
  })
})
