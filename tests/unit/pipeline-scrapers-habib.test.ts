import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { habibScraper } from '../../scripts/pipeline/scrapers/habib'
import type { Observation, ResearchSeed } from '../../scripts/pipeline/agent/types'
import type { ScrapeContext } from '../../scripts/pipeline/scrapers/types'

const PAGE_URL = 'https://habib.edu.pk/admissions/student-finance/'
const SEED: ResearchSeed = {
  seedId: 'habib-university-scholarships-aid',
  programId: 'habib-university-karachi',
  title: 'Habib University Undergraduate Scholarships',
  provider: 'Habib University',
  country: 'Pakistan',
  officialUrl: PAGE_URL,
  officialHosts: ['habib.edu.pk'],
  pageUrls: [PAGE_URL],
}
function page(text: string): Observation {
  return { url: PAGE_URL, finalUrl: PAGE_URL, status: 200, title: null, text, truncated: false, hash: 'h' }
}
function context(text: string): ScrapeContext {
  return { seed: SEED, pages: [page(text)], today: '2026-12-22', existing: null, warnings: [], fetch: async () => { throw new Error('no fetch') } }
}

describe('habibScraper', () => {
  test('reads the scholarships and financial aid page', async () => {
    const text = readFileSync(new URL('../fixtures/scrapers/habib/student-finance.txt', import.meta.url), 'utf8')
    const result = await habibScraper.scrape(context(text))
    expect(result).not.toBeNull()
    const { draft, support } = result!
    expect(draft.fundedLevels).toEqual(['bachelor'])
    expect(draft.funding.type).toBe('partial')
    expect(draft.funding.tuitionCovered).toBe(true)
    expect(draft.funding.otherBenefits.join(' ')).toMatch(/student loans/i)
    expect(draft.guide.steps.join(' ')).toMatch(/e-application/i)
    expect(draft.cycles[0]!.dates.deadline).toBeNull()
    expect(support.some((f) => f.field === 'fundedLevels' && /undergraduate degree/i.test(f.quote))).toBe(true)
  })

  test('returns null on an unrelated page', async () => {
    await expect(habibScraper.scrape(context('Habib University home page.'))).resolves.toBeNull()
  })
})
