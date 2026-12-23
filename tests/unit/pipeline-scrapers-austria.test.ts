import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { austriaScraper } from '../../scripts/pipeline/scrapers/austria'
import type { Observation, ResearchSeed } from '../../scripts/pipeline/agent/types'
import type { ScrapeContext } from '../../scripts/pipeline/scrapers/types'

const PAGE_URL = 'https://grants.at/en'
const SEED: ResearchSeed = {
  seedId: 'austrian-development-cooperation-scholarships',
  programId: 'austrian-development-cooperation-scholarships',
  title: 'Austrian scholarships',
  provider: 'OeAD (Austrian Agency for Education and Internationalisation)',
  country: 'Austria',
  officialUrl: PAGE_URL,
  officialHosts: ['grants.at'],
  pageUrls: [PAGE_URL],
}
function page(text: string): Observation {
  return { url: PAGE_URL, finalUrl: PAGE_URL, status: 200, title: null, text, truncated: false, hash: 'h' }
}
function context(text: string): ScrapeContext {
  return { seed: SEED, pages: [page(text)], today: '2026-12-22', existing: null, warnings: [], fetch: async () => { throw new Error('no fetch') } }
}

describe('austriaScraper', () => {
  test('claims the navigation-only database page without publishing facts', async () => {
    const text = readFileSync(new URL('../fixtures/scrapers/austria/grants.txt', import.meta.url), 'utf8')
    const result = await austriaScraper.scrape(context(text))
    expect(result).not.toBeNull()
    const { draft, support } = result!
    expect(draft.title).toBe(SEED.title)
    expect(draft.fundedLevels).toEqual([])
    expect(draft.cycles.length).toBe(1)
    expect(support).toEqual([])
  })

  test('returns null on an unrelated page', async () => {
    await expect(austriaScraper.scrape(context('Some other page about scholarships.'))).resolves.toBeNull()
  })
})
