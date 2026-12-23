import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { worldBankScraper } from '../../scripts/pipeline/scrapers/worldbank'
import type { Observation, ResearchSeed } from '../../scripts/pipeline/agent/types'
import type { ScrapeContext } from '../../scripts/pipeline/scrapers/types'

const PAGE_URL = 'https://www.worldbank.org/en/programs/scholarships'
const SEED: ResearchSeed = {
  seedId: 'world-bank-jjwbgsp-scholarship',
  programId: 'world-bank-jjwbgsp-scholarship',
  title: 'Joint Japan/World Bank Graduate Scholarship Program (JJ/WBGSP)',
  provider: 'World Bank / Government of Japan',
  country: 'International',
  officialUrl: PAGE_URL,
  officialHosts: ['worldbank.org'],
  pageUrls: [PAGE_URL],
}
function page(text: string): Observation {
  return { url: PAGE_URL, finalUrl: PAGE_URL, status: 200, title: null, text, truncated: false, hash: 'h' }
}
function context(text: string): ScrapeContext {
  return { seed: SEED, pages: [page(text)], today: '2026-12-22', existing: null, warnings: [], fetch: async () => { throw new Error('no fetch') } }
}

describe('worldBankScraper', () => {
  test('reads the JJ/WBGSP description and 2027 window label', async () => {
    const text = readFileSync(new URL('../fixtures/scrapers/worldbank/scholarships.txt', import.meta.url), 'utf8')
    const result = await worldBankScraper.scrape(context(text))
    expect(result).not.toBeNull()
    const { draft, support } = result!
    expect(draft.cycles[0]!.label).toBe('2027')
    expect((draft.details?.[0] as { text?: string } | undefined)?.text).toMatch(/Joint Japan\/World Bank Graduate Scholarship Program/)
    expect(support.some((f) => f.field === 'cycles[0].label')).toBe(true)
  })

  test('returns null on an unrelated page', async () => {
    await expect(worldBankScraper.scrape(context('Some other page about scholarships.'))).resolves.toBeNull()
  })
})
