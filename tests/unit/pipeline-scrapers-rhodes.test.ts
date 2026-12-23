import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { rhodesScraper } from '../../scripts/pipeline/scrapers/rhodes'
import type { Observation, ResearchSeed } from '../../scripts/pipeline/agent/types'
import type { ScrapeContext } from '../../scripts/pipeline/scrapers/types'

const PAGE_URL = 'https://www.rhodeshouse.ox.ac.uk/scholarships/applications/pakistan/'
const SEED: ResearchSeed = {
  seedId: 'rhodes-scholarship-for-pakistan',
  programId: 'rhodes-scholarship-for-pakistan',
  title: 'The Rhodes Scholarship for Pakistan',
  provider: 'The Rhodes Trust',
  country: 'United Kingdom',
  officialUrl: PAGE_URL,
  officialHosts: ['ox.ac.uk'],
  pageUrls: [PAGE_URL],
}
function page(text: string): Observation {
  return { url: PAGE_URL, finalUrl: PAGE_URL, status: 200, title: null, text, truncated: false, hash: 'h' }
}
function context(text: string): ScrapeContext {
  return { seed: SEED, pages: [page(text)], today: '2026-12-22', existing: null, warnings: [], fetch: async () => { throw new Error('no fetch') } }
}

describe('rhodesScraper', () => {
  test('reads the 2026 opening and closing dates and the constituency note', async () => {
    const text = readFileSync(new URL('../fixtures/scrapers/rhodes/pakistan.txt', import.meta.url), 'utf8')
    const result = await rhodesScraper.scrape(context(text))
    expect(result).not.toBeNull()
    const { draft, support } = result!
    expect(draft.cycles[0]!.dates.opens).toBe('2026-06-01')
    expect(draft.cycles[0]!.dates.deadline).toBe('2026-08-05')
    expect(draft.eligibility.other[0]).toMatch(/place-based/)
    expect((draft.details?.[0] as { text?: string } | undefined)?.text).toMatch(/postgraduate opportunity/)
    expect(support.some((f) => f.field === 'cycles[0].dates.deadline' && /5 August 2026/.test(f.quote))).toBe(true)
  })

  test('returns null on an unrelated page', async () => {
    await expect(rhodesScraper.scrape(context('Some other page about scholarships.'))).resolves.toBeNull()
  })
})
