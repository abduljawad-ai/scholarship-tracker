import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { bantingScraper } from '../../scripts/pipeline/scrapers/banting'
import type { Observation, ResearchSeed } from '../../scripts/pipeline/agent/types'
import type { ScrapeContext } from '../../scripts/pipeline/scrapers/types'

const PAGE_URL = 'https://banting.fellowships-bourses.gc.ca/en/home-accueil.html'
const SEED: ResearchSeed = {
  seedId: 'banting-postdoctoral-fellowships-canada',
  programId: 'banting-postdoctoral-fellowships-canada',
  title: 'Banting Postdoctoral Fellowships',
  provider: 'Government of Canada',
  country: 'Canada',
  officialUrl: PAGE_URL,
  officialHosts: ['fellowships-bourses.gc.ca'],
  pageUrls: [PAGE_URL],
}
function page(text: string): Observation {
  return { url: PAGE_URL, finalUrl: PAGE_URL, status: 200, title: null, text, truncated: false, hash: 'h' }
}
function context(text: string): ScrapeContext {
  return { seed: SEED, pages: [page(text)], today: '2026-12-22', existing: null, warnings: [], fetch: async () => { throw new Error('no fetch') } }
}

describe('bantingScraper', () => {
  test('reads the closure notice, value and duration', async () => {
    const text = readFileSync(new URL('../fixtures/scrapers/banting/home.txt', import.meta.url), 'utf8')
    const result = await bantingScraper.scrape(context(text))
    expect(result).not.toBeNull()
    const { draft, support } = result!
    expect(draft.cycles[0]!.status).toBe('closed')
    expect((draft.details?.[0] as { text?: string } | undefined)?.text).toMatch(/no longer accepting applications/)
    expect(draft.funding.currency).toBe('CAD')
    expect(draft.funding.otherBenefits).toEqual(['$70,000 per year (taxable)', '2 years (non-renewable)'])
    expect(support.some((f) => f.field === 'cycles[0].status')).toBe(true)
  })

  test('returns null on an unrelated page', async () => {
    await expect(bantingScraper.scrape(context('Some other page about scholarships.'))).resolves.toBeNull()
  })
})
