import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { hongKongScraper } from '../../scripts/pipeline/scrapers/hongkong'
import type { Observation, ResearchSeed } from '../../scripts/pipeline/agent/types'
import type { ScrapeContext } from '../../scripts/pipeline/scrapers/types'

const PAGE_URL = 'https://cerg1.ugc.edu.hk/hkpfs/index.html'
const SEED: ResearchSeed = {
  seedId: 'hong-kong-phd-fellowship-scheme',
  programId: 'hong-kong-phd-fellowship-scheme',
  title: 'Hong Kong PhD Fellowship Scheme',
  provider: 'Research Grants Council (RGC) of Hong Kong',
  country: 'Hong Kong',
  officialUrl: PAGE_URL,
  officialHosts: ['ugc.edu.hk'],
  pageUrls: [PAGE_URL],
}
function page(text: string): Observation {
  return { url: PAGE_URL, finalUrl: PAGE_URL, status: 200, title: null, text, truncated: false, hash: 'h' }
}
function context(text: string): ScrapeContext {
  return { seed: SEED, pages: [page(text)], today: '2026-12-22', existing: null, warnings: [], fetch: async () => { throw new Error('no fetch') } }
}

describe('hongKongScraper', () => {
  test('reads the PhD scope, HK$ award and 2027/28 label', async () => {
    const text = readFileSync(new URL('../fixtures/scrapers/hongkong/hkpfs.txt', import.meta.url), 'utf8')
    const result = await hongKongScraper.scrape(context(text))
    expect(result).not.toBeNull()
    const { draft, support } = result!
    expect(draft.fundedLevels).toEqual(['phd'])
    expect(draft.funding.currency).toBe('HKD')
    expect(draft.funding.otherBenefits).toEqual([
      'Annual stipend of HK$344,400',
      'Conference and research-related travel allowance of HK$14,400 per year',
    ])
    expect(draft.cycles[0]!.label).toBe('2027/28')
    expect(draft.eligibility.other.length).toBe(2)
    expect(support.some((f) => f.field === 'funding.otherBenefits')).toBe(true)
  })

  test('returns null on an unrelated page', async () => {
    await expect(hongKongScraper.scrape(context('Some other page about scholarships.'))).resolves.toBeNull()
  })
})
