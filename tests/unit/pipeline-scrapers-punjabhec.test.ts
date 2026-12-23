import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { punjabHecScraper } from '../../scripts/pipeline/scrapers/punjabhec'
import type { Observation, ResearchSeed } from '../../scripts/pipeline/agent/types'
import type { ScrapeContext } from '../../scripts/pipeline/scrapers/types'

const PAGE_URL = 'https://honhaarscholarship.punjabhec.gov.pk/'
const SEED: ResearchSeed = {
  seedId: 'punjab-honhaar-undergraduate-scholarship',
  programId: 'punjab-higher-education-department-phec',
  title: 'CM Punjab Honhaar Scholarship Program',
  provider: 'Punjab Higher Education Commission',
  country: 'Pakistan',
  officialUrl: PAGE_URL,
  officialHosts: ['punjabhec.gov.pk'],
  pageUrls: [PAGE_URL],
}
function page(text: string): Observation {
  return { url: PAGE_URL, finalUrl: PAGE_URL, status: 200, title: null, text, truncated: false, hash: 'h' }
}
function context(text: string): ScrapeContext {
  return { seed: SEED, pages: [page(text)], today: '2026-12-22', existing: null, warnings: [], fetch: async () => { throw new Error('no fetch') } }
}

describe('punjabHecScraper', () => {
  test('reads Phase-IV eligibility and the closed cycle', async () => {
    const text = readFileSync(new URL('../fixtures/scrapers/punjabhec/honhaar.txt', import.meta.url), 'utf8')
    const result = await punjabHecScraper.scrape(context(text))
    expect(result).not.toBeNull()
    const { draft, support } = result!
    expect(draft.fundedLevels).toEqual(['bachelor'])
    expect(draft.applicantStages).toEqual(['intermediate'])
    expect(draft.funding.type).toBe('tuition')
    expect(draft.funding.tuitionCovered).toBe(true)
    expect(draft.cycles[0]!.label).toBe('Phase-IV')
    expect(draft.cycles[0]!.dates.deadline).toBe('2026-11-09')
    expect(draft.cycles[0]!.status).toBe('closed')
    expect(draft.cycles[0]!.apply.url).toBeNull()
    expect(support.some((f) => f.field === 'cycles[0].status' && /Portal Closed/.test(f.quote))).toBe(true)
  })

  test('returns null on an unrelated page', async () => {
    await expect(punjabHecScraper.scrape(context('Punjab HEC home page.'))).resolves.toBeNull()
  })
})
