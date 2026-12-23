import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { bruneiScraper } from '../../scripts/pipeline/scrapers/brunei'
import type { Observation, ResearchSeed } from '../../scripts/pipeline/agent/types'
import type { ScrapeContext } from '../../scripts/pipeline/scrapers/types'

const PAGE_URL = 'https://www.mfa.gov.bn/pages/online-bdgs.aspx'
const SEED: ResearchSeed = {
  seedId: 'brunei-darussalam-government-scholarship',
  programId: 'brunei-darussalam-government-scholarship',
  title: 'Government of Brunei Darussalam Scholarship (BDGS)',
  provider: 'Ministry of Foreign Affairs, Brunei Darussalam',
  country: 'Brunei Darussalam',
  officialUrl: PAGE_URL,
  officialHosts: ['mfa.gov.bn'],
  pageUrls: [PAGE_URL],
}
function page(text: string): Observation {
  return { url: PAGE_URL, finalUrl: PAGE_URL, status: 200, title: null, text, truncated: false, hash: 'h' }
}
function context(text: string): ScrapeContext {
  return { seed: SEED, pages: [page(text)], today: '2026-12-22', existing: null, warnings: [], fetch: async () => { throw new Error('no fetch') } }
}

describe('bruneiScraper', () => {
  test('reads the 2026/2027 dates, levels, English requirement and benefits', async () => {
    const text = readFileSync(new URL('../fixtures/scrapers/brunei/bdgs.txt', import.meta.url), 'utf8')
    const result = await bruneiScraper.scrape(context(text))
    expect(result).not.toBeNull()
    const { draft, support } = result!
    expect(draft.fundedLevels).toEqual(['bachelor', 'master'])
    expect(draft.cycles[0]!.label).toBe('2026/2027')
    expect(draft.cycles[0]!.dates.opens).toBe('2025-12-15')
    expect(draft.cycles[0]!.dates.deadline).toBe('2026-02-15')
    expect(draft.eligibility.englishTest).toMatch(/IELTS score of 6\.0/)
    expect(draft.funding.type).toBe('fully-funded')
    expect(draft.funding.currency).toBe('BND')
    expect(draft.guide.documents.length).toBe(5)
    expect(support.some((f) => f.field === 'cycles[0].dates.deadline')).toBe(true)
  })

  test('returns null on an unrelated page', async () => {
    await expect(bruneiScraper.scrape(context('Some other page about scholarships.'))).resolves.toBeNull()
  })
})
