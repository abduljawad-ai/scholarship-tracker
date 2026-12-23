import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { unswScraper } from '../../scripts/pipeline/scrapers/unsw'
import type { Observation, ResearchSeed } from '../../scripts/pipeline/agent/types'
import type { ScrapeContext } from '../../scripts/pipeline/scrapers/types'

const PAGE_URL = 'https://www.scholarships.unsw.edu.au/'
const SEED: ResearchSeed = {
  seedId: 'unsw-international-scholarships',
  programId: 'unsw-international-scholarships',
  title: 'UNSW International Scholarships',
  provider: 'University of New South Wales',
  country: 'Australia',
  officialUrl: PAGE_URL,
  officialHosts: ['unsw.edu.au'],
  pageUrls: [PAGE_URL],
}
function page(text: string): Observation {
  return { url: PAGE_URL, finalUrl: PAGE_URL, status: 200, title: null, text, truncated: false, hash: 'h' }
}
function context(text: string): ScrapeContext {
  return { seed: SEED, pages: [page(text)], today: '2026-12-22', existing: null, warnings: [], fetch: async () => { throw new Error('no fetch') } }
}

describe('unswScraper', () => {
  test('claims the generic scholarships landing page without publishing the typo deadline', async () => {
    const text = readFileSync(new URL('../fixtures/scrapers/unsw/scholarships.txt', import.meta.url), 'utf8')
    const result = await unswScraper.scrape(context(text))
    expect(result).not.toBeNull()
    const { draft, support } = result!
    expect(draft.title).toBe(SEED.title)
    expect(draft.fundedLevels).toEqual([])
    expect(draft.cycles.length).toBe(1)
    expect(draft.cycles[0]!.dates.deadline).toBeNull()
    expect(support).toEqual([])
  })

  test('returns null on an unrelated page', async () => {
    await expect(unswScraper.scrape(context('Some other page about scholarships.'))).resolves.toBeNull()
  })
})
