import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { nuScraper } from '../../scripts/pipeline/scrapers/nu'
import type { Observation, ResearchSeed } from '../../scripts/pipeline/agent/types'
import type { ScrapeContext } from '../../scripts/pipeline/scrapers/types'

const PAGE_URL = 'https://nu.edu.pk/Admissions/Scholarship'
const SEED: ResearchSeed = {
  seedId: 'fast-nuces-financial-aid-study-loans',
  programId: 'national-university-of-computer-and-emerging-sciences-fast-n',
  title: 'FAST-NUCES Financial Assistance and Scholarships',
  provider: 'National University of Computer and Emerging Sciences (FAST-NUCES)',
  country: 'Pakistan',
  officialUrl: PAGE_URL,
  officialHosts: ['nu.edu.pk'],
  pageUrls: [PAGE_URL],
}
function page(text: string): Observation {
  return { url: PAGE_URL, finalUrl: PAGE_URL, status: 200, title: null, text, truncated: false, hash: 'h' }
}
function context(text: string): ScrapeContext {
  return { seed: SEED, pages: [page(text)], today: '2026-12-22', existing: null, warnings: [], fetch: async () => { throw new Error('no fetch') } }
}

describe('nuScraper', () => {
  test('reads internal sponsorships and repayment terms', async () => {
    const text = readFileSync(new URL('../fixtures/scrapers/nu/financial-aid.txt', import.meta.url), 'utf8')
    const result = await nuScraper.scrape(context(text))
    expect(result).not.toBeNull()
    const { draft, support } = result!
    expect(draft.fundedLevels).toEqual(['bachelor', 'master', 'phd'])
    expect(draft.funding.type).toBe('tuition')
    expect(draft.funding.tuitionCovered).toBe(true)
    expect(draft.funding.otherBenefits).toEqual([
      'Interest-free study loans',
      'Cash prizes for top position holders',
    ])
    expect(draft.guide.tips.join(' ')).toMatch(/Loan repayment starts/i)
    expect(draft.cycles[0]!.apply.url).toBeNull()
    expect(support.some((f) => f.field === 'funding.type' && /limited to tuition fee only/.test(f.quote))).toBe(true)
  })

  test('returns null on an unrelated page', async () => {
    await expect(nuScraper.scrape(context('FAST-NUCES home page.'))).resolves.toBeNull()
  })
})
