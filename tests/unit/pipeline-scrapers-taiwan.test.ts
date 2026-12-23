import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { taiwanScraper } from '../../scripts/pipeline/scrapers/taiwan'
import type { Observation, ResearchSeed } from '../../scripts/pipeline/agent/types'
import type { ScrapeContext } from '../../scripts/pipeline/scrapers/types'

const PAGE_URL = 'https://www.icdf.org.tw/wSite/np?ctNode=31561&mp=2'
const SEED: ResearchSeed = {
  seedId: 'taiwan-icdf-higher-education-scholarship',
  programId: 'taiwan-icdf-higher-education-scholarship',
  title: 'TaiwanICDF International Higher Education Scholarship Program',
  provider: 'International Cooperation and Development Fund (TaiwanICDF)',
  country: 'Taiwan',
  officialUrl: PAGE_URL,
  officialHosts: ['icdf.org.tw'],
  pageUrls: [PAGE_URL],
}
function page(text: string): Observation {
  return { url: PAGE_URL, finalUrl: PAGE_URL, status: 200, title: null, text, truncated: false, hash: 'h' }
}
function context(text: string): ScrapeContext {
  return { seed: SEED, pages: [page(text)], today: '2026-12-22', existing: null, warnings: [], fetch: async () => { throw new Error('no fetch') } }
}

describe('taiwanScraper', () => {
  test('claims the navigation-shell page without publishing facts', async () => {
    const text = readFileSync(new URL('../fixtures/scrapers/taiwan/scholarship.txt', import.meta.url), 'utf8')
    const result = await taiwanScraper.scrape(context(text))
    expect(result).not.toBeNull()
    const { draft, support } = result!
    expect(draft.title).toBe(SEED.title)
    expect(draft.fundedLevels).toEqual([])
    expect(draft.cycles.length).toBe(1)
    expect(draft.cycles[0]!.label).toBeNull()
    expect(support).toEqual([])
  })

  test('returns null on an unrelated page', async () => {
    await expect(taiwanScraper.scrape(context('Some other page about scholarships.'))).resolves.toBeNull()
  })
})
