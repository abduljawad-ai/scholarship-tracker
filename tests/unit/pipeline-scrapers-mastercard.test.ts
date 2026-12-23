import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { mastercardScraper } from '../../scripts/pipeline/scrapers/mastercard'
import type { Observation, ResearchSeed } from '../../scripts/pipeline/agent/types'
import type { ScrapeContext } from '../../scripts/pipeline/scrapers/types'

const PAGE_URL = 'https://mastercardfdn.org/en/what-we-do/our-programs/mastercard-foundation-scholars-program/'
const SEED: ResearchSeed = {
  seedId: 'mastercard-foundation-scholars-program',
  programId: 'mastercard-foundation-scholars-program',
  title: 'Mastercard Foundation Scholars Program',
  provider: 'Mastercard Foundation',
  country: 'Global',
  officialUrl: PAGE_URL,
  officialHosts: ['mastercardfdn.org'],
  pageUrls: [PAGE_URL],
}
function page(text: string): Observation {
  return { url: PAGE_URL, finalUrl: PAGE_URL, status: 200, title: null, text, truncated: false, hash: 'h' }
}
function context(text: string): ScrapeContext {
  return { seed: SEED, pages: [page(text)], today: '2026-12-22', existing: null, warnings: [], fetch: async () => { throw new Error('no fetch') } }
}

describe('mastercardScraper', () => {
  test('reads the levels (no PhD), support package and partner-managed application', async () => {
    const text = readFileSync(new URL('../fixtures/scrapers/mastercard/scholars.txt', import.meta.url), 'utf8')
    const result = await mastercardScraper.scrape(context(text))
    expect(result).not.toBeNull()
    const { draft, support } = result!
    expect(draft.fundedLevels).toEqual(['bachelor', 'master'])
    expect(draft.eligibility.other.length).toBe(2)
    expect(draft.funding.otherBenefits.length).toBe(7)
    expect(draft.guide.steps.length).toBe(1)
    expect(draft.guide.tips.length).toBe(1)
    expect(support.some((f) => f.field === 'fundedLevels')).toBe(true)
  })

  test('returns null on an unrelated page', async () => {
    await expect(mastercardScraper.scrape(context('Some other page about scholarships.'))).resolves.toBeNull()
  })
})
