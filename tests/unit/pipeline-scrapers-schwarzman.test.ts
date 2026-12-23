import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { schwarzmanScraper } from '../../scripts/pipeline/scrapers/schwarzman'
import type { Observation, ResearchSeed } from '../../scripts/pipeline/agent/types'
import type { ScrapeContext } from '../../scripts/pipeline/scrapers/types'

const PAGE_URL = 'https://www.schwarzmanscholars.org/'
const SEED: ResearchSeed = {
  seedId: 'schwarzman-scholars-program',
  programId: 'schwarzman-scholars-program',
  title: 'Schwarzman Scholars Program',
  provider: 'Schwarzman College, Tsinghua University',
  country: 'China',
  officialUrl: PAGE_URL,
  officialHosts: ['schwarzmanscholars.org'],
  pageUrls: [PAGE_URL],
}
function page(text: string): Observation {
  return { url: PAGE_URL, finalUrl: PAGE_URL, status: 200, title: null, text, truncated: false, hash: 'h' }
}
function context(text: string): ScrapeContext {
  return { seed: SEED, pages: [page(text)], today: '2026-12-22', existing: null, warnings: [], fetch: async () => { throw new Error('no fetch') } }
}

describe('schwarzmanScraper', () => {
  test('reads the one-year fully funded master description', async () => {
    const text = readFileSync(new URL('../fixtures/scrapers/schwarzman/home.txt', import.meta.url), 'utf8')
    const result = await schwarzmanScraper.scrape(context(text))
    expect(result).not.toBeNull()
    const { draft, support } = result!
    expect(draft.fundedLevels).toEqual(['master'])
    expect(draft.funding.type).toBe('fully-funded')
    expect(draft.details?.length).toBe(2)
    expect(draft.cycles.length).toBe(1)
    expect(support.some((f) => f.field === 'funding.type')).toBe(true)
  })

  test('returns null on an unrelated page', async () => {
    await expect(schwarzmanScraper.scrape(context('Some other page about scholarships.'))).resolves.toBeNull()
  })
})
