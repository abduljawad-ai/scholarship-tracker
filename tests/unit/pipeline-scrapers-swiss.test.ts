import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { swissScraper } from '../../scripts/pipeline/scrapers/swiss'
import type { Observation, ResearchSeed } from '../../scripts/pipeline/agent/types'
import type { ScrapeContext } from '../../scripts/pipeline/scrapers/types'

const PAGE_URL = 'https://www.sbfi.admin.ch/en/swiss-government-excellence-scholarships'
const SEED: ResearchSeed = {
  seedId: 'swiss-government-excellence-scholarships',
  programId: 'swiss-government-excellence-scholarships',
  title: 'Swiss Government Excellence Scholarships',
  provider: 'State Secretariat for Education, Research and Innovation (SERI)',
  country: 'Switzerland',
  officialUrl: PAGE_URL,
  officialHosts: ['sbfi.admin.ch'],
  pageUrls: [PAGE_URL],
}
function page(text: string): Observation {
  return { url: PAGE_URL, finalUrl: PAGE_URL, status: 200, title: null, text, truncated: false, hash: 'h' }
}
function context(text: string): ScrapeContext {
  return { seed: SEED, pages: [page(text)], today: '2026-12-22', existing: null, warnings: [], fetch: async () => { throw new Error('no fetch') } }
}

describe('swissScraper', () => {
  test('reads the age limit, CHF stipend, 2026 opening and 2027-2028 label', async () => {
    const text = readFileSync(new URL('../fixtures/scrapers/swiss/scholarships.txt', import.meta.url), 'utf8')
    const result = await swissScraper.scrape(context(text))
    expect(result).not.toBeNull()
    const { draft, support } = result!
    expect(draft.eligibility.ageMax).toBe(35)
    expect(draft.eligibility.minDegree).toBe('master')
    expect(draft.funding.type).toBe('stipend')
    expect(draft.funding.monthlyStipend).toBe(2450)
    expect(draft.funding.currency).toBe('CHF')
    expect(draft.cycles[0]!.label).toBe('2027 – 2028')
    expect(draft.cycles[0]!.dates.opens).toBe('2026-08-20')
    expect(support.some((f) => f.field === 'funding.monthlyStipend')).toBe(true)
  })

  test('returns null on an unrelated page', async () => {
    await expect(swissScraper.scrape(context('Some other page about scholarships.'))).resolves.toBeNull()
  })
})
