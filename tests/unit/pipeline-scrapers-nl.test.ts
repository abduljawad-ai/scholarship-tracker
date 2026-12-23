import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { nlScraper } from '../../scripts/pipeline/scrapers/nl'
import type { Observation, ResearchSeed } from '../../scripts/pipeline/agent/types'
import type { ScrapeContext } from '../../scripts/pipeline/scrapers/types'

const PAGE_URL = 'https://www.studyinnl.org/finances/nl-scholarship'
const SEED: ResearchSeed = {
  seedId: 'netherlands-nl-scholarship',
  programId: 'netherlands-nl-scholarship',
  title: 'NL Scholarship',
  provider: 'Dutch Ministry of Education, Culture and Science',
  country: 'Netherlands',
  officialUrl: PAGE_URL,
  officialHosts: ['studyinnl.org'],
  pageUrls: [PAGE_URL],
}
function page(text: string): Observation {
  return { url: PAGE_URL, finalUrl: PAGE_URL, status: 200, title: null, text, truncated: false, hash: 'h' }
}
function context(text: string): ScrapeContext {
  return { seed: SEED, pages: [page(text)], today: '2026-12-22', existing: null, warnings: [], fetch: async () => { throw new Error('no fetch') } }
}

describe('nlScraper', () => {
  test('reads the open 2027-2028 period, €5,000 award and criteria', async () => {
    const text = readFileSync(new URL('../fixtures/scrapers/nl/scholarship.txt', import.meta.url), 'utf8')
    const result = await nlScraper.scrape(context(text))
    expect(result).not.toBeNull()
    const { draft, support } = result!
    expect(draft.fundedLevels).toEqual(['bachelor', 'master'])
    expect(draft.cycles[0]!.label).toBe('2027-2028')
    expect(draft.cycles[0]!.status).toBe('open')
    expect(draft.funding.type).toBe('partial')
    expect(draft.funding.currency).toBe('EUR')
    expect(draft.eligibility.nationalities).toEqual(['non-EEA'])
    expect(draft.eligibility.other.length).toBe(4)
    expect(support.some((f) => f.field === 'cycles[0].status')).toBe(true)
  })

  test('returns null on an unrelated page', async () => {
    await expect(nlScraper.scrape(context('Some other page about scholarships.'))).resolves.toBeNull()
  })
})
