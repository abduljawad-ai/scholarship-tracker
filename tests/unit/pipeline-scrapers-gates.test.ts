import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { gatesScraper } from '../../scripts/pipeline/scrapers/gates'
import type { Observation, ResearchSeed } from '../../scripts/pipeline/agent/types'
import type { ScrapeContext } from '../../scripts/pipeline/scrapers/types'

const PAGE_URL = 'https://www.gatescambridge.org/'
const SEED: ResearchSeed = {
  seedId: 'gates-cambridge-scholarship',
  programId: 'gates-cambridge-scholarship',
  title: 'Gates Cambridge Scholarship',
  provider: 'Gates Cambridge Trust',
  country: 'United Kingdom',
  officialUrl: PAGE_URL,
  officialHosts: ['gatescambridge.org'],
  pageUrls: [PAGE_URL],
}
function page(text: string): Observation {
  return { url: PAGE_URL, finalUrl: PAGE_URL, status: 200, title: null, text, truncated: false, hash: 'h' }
}
function context(text: string): ScrapeContext {
  return { seed: SEED, pages: [page(text)], today: '2026-12-22', existing: null, warnings: [], fetch: async () => { throw new Error('no fetch') } }
}

describe('gatesScraper', () => {
  test('reads the programme description from the home page', async () => {
    const text = readFileSync(new URL('../fixtures/scrapers/gates/home.txt', import.meta.url), 'utf8')
    const result = await gatesScraper.scrape(context(text))
    expect(result).not.toBeNull()
    const { draft, support } = result!
    expect(draft.details?.[0]?.heading).toBe('About the Scholarship')
    expect((draft.details?.[0] as { text?: string } | undefined)?.text).toMatch(/international scholarship programme at the University of Cambridge/)
    expect(draft.fundedLevels).toEqual([])
    expect(draft.cycles.length).toBe(1)
    expect(support.some((f) => f.field === 'details')).toBe(true)
  })

  test('returns null on an unrelated page', async () => {
    await expect(gatesScraper.scrape(context('Some other page about scholarships.'))).resolves.toBeNull()
  })
})
