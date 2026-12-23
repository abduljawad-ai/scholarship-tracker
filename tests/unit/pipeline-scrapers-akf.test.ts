import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { akfScraper } from '../../scripts/pipeline/scrapers/akf'
import type { Observation, ResearchSeed } from '../../scripts/pipeline/agent/types'
import type { ScrapeContext } from '../../scripts/pipeline/scrapers/types'

const PAGE_URL = 'https://the.akdn/en/what-we-do/developing-human-capacity/education/international-scholarships'
const SEED: ResearchSeed = {
  seedId: 'akf-international-scholarship-programme',
  programId: 'akf-international-scholarship-programme',
  title: 'AKF International Scholarship Programme',
  provider: 'Aga Khan Foundation',
  country: 'Pakistan',
  officialUrl: PAGE_URL,
  officialHosts: ['the.akdn'],
  pageUrls: [PAGE_URL],
}
function page(text: string): Observation {
  return { url: PAGE_URL, finalUrl: PAGE_URL, status: 200, title: null, text, truncated: false, hash: 'h' }
}
function context(text: string): ScrapeContext {
  return { seed: SEED, pages: [page(text)], today: '2026-12-22', existing: null, warnings: [], fetch: async () => { throw new Error('no fetch') } }
}

describe('akfScraper', () => {
  test('reads the closed cycle, criteria and half-grant half-loan terms', async () => {
    const text = readFileSync(new URL('../fixtures/scrapers/akf/scholarships.txt', import.meta.url), 'utf8')
    const result = await akfScraper.scrape(context(text))
    expect(result).not.toBeNull()
    const { draft, support } = result!
    expect(draft.fundedLevels).toEqual(['master', 'phd'])
    expect(draft.cycles[0]!.label).toBe('2026-2027')
    expect(draft.cycles[0]!.status).toBe('closed')
    expect(draft.eligibility.minDegree).toBe('bachelor')
    expect(draft.funding.type).toBe('partial')
    expect(draft.funding.otherBenefits.length).toBe(2)
    expect(support.some((f) => f.field === 'cycles[0].label')).toBe(true)
  })

  test('returns null on an unrelated page', async () => {
    await expect(akfScraper.scrape(context('Some other page about scholarships.'))).resolves.toBeNull()
  })
})
