import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { ubcScraper } from '../../scripts/pipeline/scrapers/ubc'
import type { Observation, ResearchSeed } from '../../scripts/pipeline/agent/types'
import type { ScrapeContext } from '../../scripts/pipeline/scrapers/types'

const PAGE_URL = 'https://you.ubc.ca/financial-planning/scholarships-awards-international-students/international-scholars/'
const SEED: ResearchSeed = {
  seedId: 'ubc-international-scholars-program',
  programId: 'ubc-international-scholars-program',
  title: 'UBC International Scholars Program',
  provider: 'University of British Columbia',
  country: 'Canada',
  officialUrl: PAGE_URL,
  officialHosts: ['ubc.ca'],
  pageUrls: [PAGE_URL],
}
function page(text: string): Observation {
  return { url: PAGE_URL, finalUrl: PAGE_URL, status: 200, title: null, text, truncated: false, hash: 'h' }
}
function context(text: string): ScrapeContext {
  return { seed: SEED, pages: [page(text)], today: '2026-12-22', existing: null, warnings: [], fetch: async () => { throw new Error('no fetch') } }
}

describe('ubcScraper', () => {
  test('reads the closed September 2027 cycle and eligibility requirements', async () => {
    const text = readFileSync(new URL('../fixtures/scrapers/ubc/international-scholars.txt', import.meta.url), 'utf8')
    const result = await ubcScraper.scrape(context(text))
    expect(result).not.toBeNull()
    const { draft, support } = result!
    expect(draft.cycles[0]!.label).toBe('2027')
    expect(draft.cycles[0]!.status).toBe('closed')
    expect(draft.eligibility.other.length).toBe(6)
    expect(draft.guide.tips.length).toBe(1)
    expect(draft.funding.otherBenefits).toEqual([])
    expect(support.some((f) => f.field === 'cycles[0].status')).toBe(true)
  })

  test('returns null on an unrelated page', async () => {
    await expect(ubcScraper.scrape(context('Some other page about scholarships.'))).resolves.toBeNull()
  })
})
