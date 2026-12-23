import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { irelandScraper } from '../../scripts/pipeline/scrapers/ireland'
import type { Observation, ResearchSeed } from '../../scripts/pipeline/agent/types'
import type { ScrapeContext } from '../../scripts/pipeline/scrapers/types'

const PAGE_URL = 'https://research.ie/funding/goipg/'
const SEED: ResearchSeed = {
  seedId: 'government-of-ireland-postgraduate-scholarship',
  programId: 'government-of-ireland-postgraduate-scholarship',
  title: 'Government of Ireland Postgraduate Scholarship Programme',
  provider: 'Research Ireland',
  country: 'Ireland',
  officialUrl: PAGE_URL,
  officialHosts: ['research.ie'],
  pageUrls: [PAGE_URL],
}
function page(text: string): Observation {
  return { url: PAGE_URL, finalUrl: PAGE_URL, status: 200, title: null, text, truncated: false, hash: 'h' }
}
function context(text: string): ScrapeContext {
  return { seed: SEED, pages: [page(text)], today: '2026-12-22', existing: null, warnings: [], fetch: async () => { throw new Error('no fetch') } }
}

describe('irelandScraper', () => {
  test('reads the closed 2025 call, funding breakdown and key dates', async () => {
    const text = readFileSync(new URL('../fixtures/scrapers/ireland/goipg.txt', import.meta.url), 'utf8')
    const result = await irelandScraper.scrape(context(text))
    expect(result).not.toBeNull()
    const { draft, support } = result!
    expect(draft.cycles[0]!.label).toBe('2025')
    expect(draft.cycles[0]!.status).toBe('closed')
    expect(draft.cycles[0]!.dates.opens).toBe('2024-08-29')
    expect(draft.cycles[0]!.dates.deadline).toBe('2024-10-10')
    expect(draft.cycles[0]!.dates.studyStart).toBe('2025-09-01')
    expect(draft.funding.otherBenefits.length).toBe(3)
    expect(draft.eligibility.other[0]).toMatch(/18%/)
    expect(support.some((f) => f.field === 'cycles[0].dates.deadline')).toBe(true)
  })

  test('returns null on an unrelated page', async () => {
    await expect(irelandScraper.scrape(context('Some other page about scholarships.'))).resolves.toBeNull()
  })
})
