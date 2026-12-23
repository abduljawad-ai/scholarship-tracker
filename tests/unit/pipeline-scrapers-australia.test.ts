import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { australiaScraper } from '../../scripts/pipeline/scrapers/australia'
import type { Observation, ResearchSeed } from '../../scripts/pipeline/agent/types'
import type { ScrapeContext } from '../../scripts/pipeline/scrapers/types'

const PAGE_URL = 'https://australiaawardspakistan.org/'
const SEED: ResearchSeed = {
  seedId: 'australia-awards-pakistan-intake',
  programId: 'australia-awards-pakistan-intake',
  title: 'Australia Awards Pakistan',
  provider: 'Australian Government Department of Foreign Affairs and Trade (DFAT)',
  country: 'Australia',
  officialUrl: PAGE_URL,
  officialHosts: ['australiaawardspakistan.org'],
  pageUrls: [PAGE_URL],
}
function page(text: string): Observation {
  return { url: PAGE_URL, finalUrl: PAGE_URL, status: 200, title: null, text, truncated: false, hash: 'h' }
}
function context(text: string): ScrapeContext {
  return { seed: SEED, pages: [page(text)], today: '2026-12-22', existing: null, warnings: [], fetch: async () => { throw new Error('no fetch') } }
}

describe('australiaScraper', () => {
  test('reads the reopening status from the country page', async () => {
    const text = readFileSync(new URL('../fixtures/scrapers/australia/home.txt', import.meta.url), 'utf8')
    const result = await australiaScraper.scrape(context(text))
    expect(result).not.toBeNull()
    const { draft, support } = result!
    expect((draft.details?.[0] as { text?: string } | undefined)?.text).toMatch(/will reopen in early 2027/)
    expect(draft.cycles[0]!.status).toBe('upcoming')
    expect(draft.cycles[0]!.label).toBeNull()
    expect(support.some((f) => f.field === 'details')).toBe(true)
  })

  test('returns null on an unrelated page', async () => {
    await expect(australiaScraper.scrape(context('Some other page about scholarships.'))).resolves.toBeNull()
  })
})
