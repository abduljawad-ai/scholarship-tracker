import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { daldaScraper } from '../../scripts/pipeline/scrapers/dalda'
import type { Observation, ResearchSeed } from '../../scripts/pipeline/agent/types'
import type { ScrapeContext } from '../../scripts/pipeline/scrapers/types'

const PAGE_URL = 'https://daldafoundation.pk/'
const SEED: ResearchSeed = {
  seedId: 'dalda-foundation-scholarships',
  programId: 'dalda-foundation-trust',
  title: 'Dalda Foundation Trust Scholarship',
  provider: 'Dalda Foundation Trust',
  country: 'Pakistan',
  officialUrl: PAGE_URL,
  officialHosts: ['daldafoundation.pk'],
  pageUrls: [PAGE_URL],
}
function page(text: string): Observation {
  return { url: PAGE_URL, finalUrl: PAGE_URL, status: 200, title: null, text, truncated: false, hash: 'h' }
}
function context(text: string): ScrapeContext {
  return { seed: SEED, pages: [page(text)], today: '2026-12-22', existing: null, warnings: [], fetch: async () => { throw new Error('no fetch') } }
}

describe('daldaScraper', () => {
  test('reads the annual process and eligibility', async () => {
    const text = readFileSync(new URL('../fixtures/scrapers/dalda/home.txt', import.meta.url), 'utf8')
    const result = await daldaScraper.scrape(context(text))
    expect(result).not.toBeNull()
    const { draft, support } = result!
    expect(draft.cycles[0]!.label).toBe('Annual')
    expect(draft.cycles[0]!.dates.opens).toBeNull()
    expect(draft.cycles[0]!.dates.deadline).toBeNull()
    expect(draft.eligibility.other).toEqual(['Students faced with economic challenges'])
    expect(support.some((f) => f.field === 'cycles[0].label' && /annual process/.test(f.quote))).toBe(true)
  })

  test('returns null on an unrelated page', async () => {
    await expect(daldaScraper.scrape(context('Dalda Foundation home page.'))).resolves.toBeNull()
  })
})
