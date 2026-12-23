import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { sydneyScraper } from '../../scripts/pipeline/scrapers/sydney'
import type { Observation, ResearchSeed } from '../../scripts/pipeline/agent/types'
import type { ScrapeContext } from '../../scripts/pipeline/scrapers/types'

const PAGE_URL = 'https://www.sydney.edu.au/scholarships/'
const SEED: ResearchSeed = {
  seedId: 'usyd-international-scholarships',
  programId: 'usyd-international-scholarships',
  title: 'University of Sydney International Scholarships',
  provider: 'University of Sydney',
  country: 'Australia',
  officialUrl: PAGE_URL,
  officialHosts: ['sydney.edu.au'],
  pageUrls: [PAGE_URL],
}
function page(text: string): Observation {
  return { url: PAGE_URL, finalUrl: PAGE_URL, status: 200, title: null, text, truncated: false, hash: 'h' }
}
function context(text: string): ScrapeContext {
  return { seed: SEED, pages: [page(text)], today: '2026-12-22', existing: null, warnings: [], fetch: async () => { throw new Error('no fetch') } }
}

describe('sydneyScraper', () => {
  test('claims the generic scholarships landing page without publishing facts', async () => {
    const text = readFileSync(new URL('../fixtures/scrapers/sydney/scholarships.txt', import.meta.url), 'utf8')
    const result = await sydneyScraper.scrape(context(text))
    expect(result).not.toBeNull()
    const { draft, support } = result!
    expect(draft.title).toBe(SEED.title)
    expect(draft.fundedLevels).toEqual([])
    expect(draft.cycles.length).toBe(1)
    expect(support).toEqual([])
  })

  test('returns null on an unrelated page', async () => {
    await expect(sydneyScraper.scrape(context('Some other page about scholarships.'))).resolves.toBeNull()
  })
})
