import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { hungaricumScraper } from '../../scripts/pipeline/scrapers/hungaricum'
import type { Observation, ResearchSeed } from '../../scripts/pipeline/agent/types'
import type { ScrapeContext } from '../../scripts/pipeline/scrapers/types'

const PAGE_URL = 'https://stipendiumhungaricum.hu/apply/'
const SEED: ResearchSeed = {
  seedId: 'stipendium-hungaricum-programme',
  programId: 'stipendium-hungaricum-programme',
  title: 'Stipendium Hungaricum',
  provider: 'Tempus Public Foundation',
  country: 'Hungary',
  officialUrl: PAGE_URL,
  officialHosts: ['stipendiumhungaricum.hu'],
  pageUrls: [PAGE_URL],
}
function page(text: string): Observation {
  return { url: PAGE_URL, finalUrl: PAGE_URL, status: 200, title: null, text, truncated: false, hash: 'h' }
}
function context(text: string): ScrapeContext {
  return { seed: SEED, pages: [page(text)], today: '2026-12-22', existing: null, warnings: [], fetch: async () => { throw new Error('no fetch') } }
}

describe('hungaricumScraper', () => {
  test('reads the application timeline and levels', async () => {
    const text = readFileSync(new URL('../fixtures/scrapers/hungaricum/apply.txt', import.meta.url), 'utf8')
    const result = await hungaricumScraper.scrape(context(text))
    expect(result).not.toBeNull()
    const { draft, support } = result!
    expect(draft.fundedLevels).toEqual(['bachelor', 'master', 'phd'])
    expect(draft.cycles[0]!.dates.deadline).toBe('2027-01-15')
    expect(draft.cycles[0]!.dates.resultsDate).toBe('2027-07-15')
    expect(draft.cycles[0]!.dates.studyStart).toBe('2027-09-30')
    expect(draft.guide.timeline.length).toBe(7)
    expect(support.some((f) => f.field === 'cycles[0].dates.deadline' && /2027-01-15/.test(f.quote))).toBe(true)
  })

  test('returns null on an unrelated page', async () => {
    await expect(hungaricumScraper.scrape(context('Some other page about scholarships.'))).resolves.toBeNull()
  })
})
