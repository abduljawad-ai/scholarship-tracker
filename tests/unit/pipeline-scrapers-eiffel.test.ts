import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { eiffelScraper } from '../../scripts/pipeline/scrapers/eiffel'
import type { Observation, ResearchSeed } from '../../scripts/pipeline/agent/types'
import type { ScrapeContext } from '../../scripts/pipeline/scrapers/types'

const PAGE_URL = 'https://www.campusfrance.org/en/france-excellence-eiffel-scholarship-program'
const SEED: ResearchSeed = {
  seedId: 'france-excellence-eiffel-scholarship',
  programId: 'france-excellence-eiffel-scholarship',
  title: 'France Excellence Eiffel',
  provider: 'Campus France',
  country: 'France',
  officialUrl: PAGE_URL,
  officialHosts: ['campusfrance.org'],
  pageUrls: [PAGE_URL],
}
function page(text: string): Observation {
  return { url: PAGE_URL, finalUrl: PAGE_URL, status: 200, title: null, text, truncated: false, hash: 'h' }
}
function context(text: string): ScrapeContext {
  return { seed: SEED, pages: [page(text)], today: '2026-12-22', existing: null, warnings: [], fetch: async () => { throw new Error('no fetch') } }
}

describe('eiffelScraper', () => {
  test('reads the open 2027 call, deadline, results date and levels', async () => {
    const text = readFileSync(new URL('../fixtures/scrapers/eiffel/program.txt', import.meta.url), 'utf8')
    const result = await eiffelScraper.scrape(context(text))
    expect(result).not.toBeNull()
    const { draft, support } = result!
    expect(draft.fundedLevels).toEqual(['master', 'phd'])
    expect(draft.cycles[0]!.label).toBe('2027')
    expect(draft.cycles[0]!.status).toBe('open')
    expect(draft.cycles[0]!.dates.deadline).toBe('2027-01-06')
    expect(draft.cycles[0]!.dates.resultsDate).toBe('2027-04-12')
    expect(draft.eligibility.other.length).toBe(2)
    expect(support.some((f) => f.field === 'cycles[0].dates.deadline')).toBe(true)
  })

  test('returns null on an unrelated page', async () => {
    await expect(eiffelScraper.scrape(context('Some other page about scholarships.'))).resolves.toBeNull()
  })
})
