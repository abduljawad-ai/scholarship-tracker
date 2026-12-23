import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { pbmScraper } from '../../scripts/pipeline/scrapers/pbm'
import type { Observation, ResearchSeed } from '../../scripts/pipeline/agent/types'
import type { ScrapeContext } from '../../scripts/pipeline/scrapers/types'

const PAGE_URL = 'https://pbm.gov.pk/projects.html'
const SEED: ResearchSeed = {
  seedId: 'pbm-individual-financial-assistance-education',
  programId: 'pakistan-bait-ul-mal-pbm-government-of-pakistan',
  title: 'Individual Financial Assistance (Education)',
  provider: 'Pakistan Bait-ul-Mal (PBM)',
  country: 'Pakistan',
  officialUrl: PAGE_URL,
  officialHosts: ['pbm.gov.pk'],
  pageUrls: [PAGE_URL],
}
function page(text: string): Observation {
  return { url: PAGE_URL, finalUrl: PAGE_URL, status: 200, title: null, text, truncated: false, hash: 'h' }
}
function context(text: string): ScrapeContext {
  return { seed: SEED, pages: [page(text)], today: '2026-12-22', existing: null, warnings: [], fetch: async () => { throw new Error('no fetch') } }
}

describe('pbmScraper', () => {
  test('reads only the education assistance section', async () => {
    const text = readFileSync(new URL('../fixtures/scrapers/pbm/projects.txt', import.meta.url), 'utf8')
    const result = await pbmScraper.scrape(context(text))
    expect(result).not.toBeNull()
    const { draft, support } = result!
    expect(draft.funding.type).toBe('tuition')
    expect(draft.funding.tuitionCovered).toBe(true)
    expect(draft.eligibility.other.join(' ')).toMatch(/74,000/)
    expect(draft.guide.documents).toHaveLength(5)
    expect(draft.guide.documents[0]).toBe('Application with address, thumb signature, CNIC/B-form (if < 18 years)')
    expect(draft.cycles[0]!.dates.deadline).toBeNull()
    expect(support.some((f) => f.field === 'funding.type' && /university fees/.test(f.quote))).toBe(true)
  })

  test('returns null on an unrelated page', async () => {
    await expect(pbmScraper.scrape(context('Pakistan Bait-ul-Mal home page.'))).resolves.toBeNull()
  })
})
