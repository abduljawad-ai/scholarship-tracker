import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { romaniaScraper } from '../../scripts/pipeline/scrapers/romania'
import type { Observation, ResearchSeed } from '../../scripts/pipeline/agent/types'
import type { ScrapeContext } from '../../scripts/pipeline/scrapers/types'

const PAGE_URL = 'https://scholarships.studyinromania.gov.ro/'
const SEED: ResearchSeed = {
  seedId: 'romanian-government-scholarships',
  programId: 'romanian-government-scholarships',
  title: 'Romanian Government Scholarships',
  provider: 'Ministry of Foreign Affairs (MAE), Romania',
  country: 'Romania',
  officialUrl: PAGE_URL,
  officialHosts: ['studyinromania.gov.ro'],
  pageUrls: [PAGE_URL],
}
function page(text: string): Observation {
  return { url: PAGE_URL, finalUrl: PAGE_URL, status: 200, title: null, text, truncated: false, hash: 'h' }
}
function context(text: string): ScrapeContext {
  return { seed: SEED, pages: [page(text)], today: '2026-12-22', existing: null, warnings: [], fetch: async () => { throw new Error('no fetch') } }
}

describe('romaniaScraper', () => {
  test('reads the non-EU scope and minimum average', async () => {
    const text = readFileSync(new URL('../fixtures/scrapers/romania/home.txt', import.meta.url), 'utf8')
    const result = await romaniaScraper.scrape(context(text))
    expect(result).not.toBeNull()
    const { draft, support } = result!
    expect(draft.eligibility.nationalities).toEqual(['non-EU'])
    expect(draft.eligibility.minMarks).toBe('7')
    expect(draft.eligibility.other.length).toBe(1)
    expect((draft.details?.[0] as { text?: string } | undefined)?.text).toMatch(/annual scholarship programme/)
    expect(support.some((f) => f.field === 'eligibility.nationalities')).toBe(true)
  })

  test('returns null on an unrelated page', async () => {
    await expect(romaniaScraper.scrape(context('Some other page about scholarships.'))).resolves.toBeNull()
  })
})
