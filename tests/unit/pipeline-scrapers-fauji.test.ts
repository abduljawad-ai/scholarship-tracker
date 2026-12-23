import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { faujiScraper } from '../../scripts/pipeline/scrapers/fauji'
import type { Observation, ResearchSeed } from '../../scripts/pipeline/agent/types'
import type { ScrapeContext } from '../../scripts/pipeline/scrapers/types'

const PAGE_URL = 'https://www.fauji.org.pk/stipend.php'
const SEED: ResearchSeed = {
  seedId: 'fauji-foundation-educational-stipends',
  programId: 'fauji-foundation-pakistan',
  title: 'Fauji Foundation Educational Stipend Scheme',
  provider: 'Fauji Foundation',
  country: 'Pakistan',
  officialUrl: PAGE_URL,
  officialHosts: ['fauji.org.pk'],
  pageUrls: [PAGE_URL],
}
function page(text: string): Observation {
  return { url: PAGE_URL, finalUrl: PAGE_URL, status: 200, title: null, text, truncated: false, hash: 'h' }
}
function context(text: string): ScrapeContext {
  return { seed: SEED, pages: [page(text)], today: '2026-12-22', existing: null, warnings: [], fetch: async () => { throw new Error('no fetch') } }
}

describe('faujiScraper', () => {
  test('reads the 2026-27 online window and portal URL', async () => {
    const text = readFileSync(new URL('../fixtures/scrapers/fauji/stipend.txt', import.meta.url), 'utf8')
    const result = await faujiScraper.scrape(context(text))
    expect(result).not.toBeNull()
    const { draft, support } = result!
    expect(draft.funding.type).toBe('stipend')
    expect(draft.cycles[0]!.label).toBe('2026-27')
    expect(draft.cycles[0]!.dates.opens).toBe('2026-10-01')
    expect(draft.cycles[0]!.dates.deadline).toBe('2027-05-31')
    expect(draft.cycles[0]!.apply.url).toBe('https://stipend.fauji.org.pk')
    expect(support.some((f) => f.field === 'cycles[0].apply.url' && /stipend\.fauji\.org\.pk/.test(f.quote))).toBe(true)
  })

  test('returns null on an unrelated page', async () => {
    await expect(faujiScraper.scrape(context('Fauji Foundation home page.'))).resolves.toBeNull()
  })
})
