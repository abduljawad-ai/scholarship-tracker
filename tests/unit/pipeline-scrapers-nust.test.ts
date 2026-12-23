import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { nustScraper } from '../../scripts/pipeline/scrapers/nust'
import type { Observation, ResearchSeed } from '../../scripts/pipeline/agent/types'
import type { ScrapeContext } from '../../scripts/pipeline/scrapers/types'

const PAGE_URL = 'https://nust.edu.pk/admissions/scholarships/'
const SEED: ResearchSeed = {
  seedId: 'nust-need-based-financial-aid',
  programId: 'national-university-of-sciences-and-technology-nust-islamaba',
  title: 'NUST Need-Based Scholarship',
  provider: 'National University of Sciences and Technology (NUST)',
  country: 'Pakistan',
  officialUrl: PAGE_URL,
  officialHosts: ['nust.edu.pk'],
  pageUrls: [PAGE_URL],
}
function page(text: string): Observation {
  return { url: PAGE_URL, finalUrl: PAGE_URL, status: 200, title: null, text, truncated: false, hash: 'h' }
}
function context(text: string): ScrapeContext {
  return { seed: SEED, pages: [page(text)], today: '2026-12-22', existing: null, warnings: [], fetch: async () => { throw new Error('no fetch') } }
}

describe('nustScraper', () => {
  test('reads the need-based and merit scholarship introduction', async () => {
    const text = readFileSync(new URL('../fixtures/scrapers/nust/scholarships.txt', import.meta.url), 'utf8')
    const result = await nustScraper.scrape(context(text))
    expect(result).not.toBeNull()
    const { draft, support } = result!
    expect(draft.funding.otherBenefits).toEqual(['Need-based scholarships', 'Merit-based scholarships'])
    expect(draft.eligibility.other.join(' ')).toMatch(/underprivileged/)
    expect(draft.cycles[0]!.dates.deadline).toBeNull()
    expect(draft.cycles[0]!.apply.url).toBeNull()
    expect(support.some((f) => f.field === 'funding.otherBenefits' && /need-based scholarship/.test(f.quote))).toBe(true)
  })

  test('returns null on an unrelated page', async () => {
    await expect(nustScraper.scrape(context('NUST home page.'))).resolves.toBeNull()
  })
})
