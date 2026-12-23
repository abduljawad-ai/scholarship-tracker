import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { isdbScraper } from '../../scripts/pipeline/scrapers/isdb'
import type { Observation, ResearchSeed } from '../../scripts/pipeline/agent/types'
import type { ScrapeContext } from '../../scripts/pipeline/scrapers/types'

const PAGE_URL = 'https://www.isdb.org/scholarships'
const SEED: ResearchSeed = {
  seedId: 'isdb-scholarship-programmes',
  programId: 'isdb-scholarship-programmes',
  title: 'IsDB Scholarship Programmes',
  provider: 'Islamic Development Bank (IsDB)',
  country: 'International',
  officialUrl: PAGE_URL,
  officialHosts: ['isdb.org'],
  pageUrls: [PAGE_URL],
}
function page(text: string): Observation {
  return { url: PAGE_URL, finalUrl: PAGE_URL, status: 200, title: null, text, truncated: false, hash: 'h' }
}
function context(text: string): ScrapeContext {
  return { seed: SEED, pages: [page(text)], today: '2026-12-22', existing: null, warnings: [], fetch: async () => { throw new Error('no fetch') } }
}

describe('isdbScraper', () => {
  test('reads the 2027-2028 announcement', async () => {
    const text = readFileSync(new URL('../fixtures/scrapers/isdb/scholarships.txt', import.meta.url), 'utf8')
    const result = await isdbScraper.scrape(context(text))
    expect(result).not.toBeNull()
    const { draft, support } = result!
    expect(draft.cycles[0]!.label).toBe('2027-2028')
    expect((draft.details?.[0] as { text?: string } | undefined)?.text).toMatch(/opening of applications for its Scholarship Programs/)
    expect(support.some((f) => f.field === 'cycles[0].label')).toBe(true)
  })

  test('returns null on an unrelated page', async () => {
    await expect(isdbScraper.scrape(context('Some other page about scholarships.'))).resolves.toBeNull()
  })
})
