import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { siScraper } from '../../scripts/pipeline/scrapers/si'
import type { Observation, ResearchSeed } from '../../scripts/pipeline/agent/types'
import type { ScrapeContext } from '../../scripts/pipeline/scrapers/types'

const PAGE_URL = 'https://si.se/en/apply/scholarships/swedish-institute-scholarships-for-global-professionals/'
const SEED: ResearchSeed = {
  seedId: 'swedish-institute-scholarships-global-professionals',
  programId: 'swedish-institute-scholarships-global-professionals',
  title: 'SI Scholarship for Global Professionals',
  provider: 'Swedish Institute (SI)',
  country: 'Sweden',
  officialUrl: PAGE_URL,
  officialHosts: ['si.se'],
  pageUrls: [PAGE_URL],
}
function page(text: string): Observation {
  return { url: PAGE_URL, finalUrl: PAGE_URL, status: 200, title: null, text, truncated: false, hash: 'h' }
}
function context(text: string): ScrapeContext {
  return { seed: SEED, pages: [page(text)], today: '2026-12-22', existing: null, warnings: [], fetch: async () => { throw new Error('no fetch') } }
}

describe('siScraper', () => {
  test('reads countries, fields, benefits and 2027 key dates', async () => {
    const text = readFileSync(new URL('../fixtures/scrapers/si/scholarship.txt', import.meta.url), 'utf8')
    const result = await siScraper.scrape(context(text))
    expect(result).not.toBeNull()
    const { draft, support } = result!
    expect(draft.fundedLevels).toEqual(['master'])
    expect(draft.fields).toEqual(['Governance', 'Public Health', 'Entrepreneurship and Innovation', 'STEM'])
    expect(draft.eligibility.nationalities.length).toBe(34)
    expect(draft.funding.monthlyStipend).toBe(12000)
    expect(draft.funding.currency).toBe('SEK')
    expect(draft.cycles[0]!.label).toBe('2027/2028')
    expect(draft.cycles[0]!.dates.opens).toBe('2027-02-08')
    expect(draft.cycles[0]!.dates.deadline).toBe('2027-02-24')
    expect(draft.cycles[0]!.dates.resultsDate).toBe('2027-04-22')
    expect(support.some((f) => f.field === 'cycles[0].dates.deadline')).toBe(true)
  })

  test('returns null on an unrelated page', async () => {
    await expect(siScraper.scrape(context('Some other page about scholarships.'))).resolves.toBeNull()
  })
})
