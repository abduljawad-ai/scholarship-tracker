import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { akuScraper } from '../../scripts/pipeline/scrapers/aku'
import type { Observation, ResearchSeed } from '../../scripts/pipeline/agent/types'
import type { ScrapeContext } from '../../scripts/pipeline/scrapers/types'

const PAGE_URL = 'https://www.aku.edu/admissions/fees-and-funding/Pages/financial-assistance-pk.aspx'
const SEED: ResearchSeed = {
  seedId: 'aku-financial-assistance-programme',
  programId: 'aga-khan-university-aku-karachi',
  title: 'Aga Khan University Financial Assistance',
  provider: 'Aga Khan University',
  country: 'Pakistan',
  officialUrl: PAGE_URL,
  officialHosts: ['aku.edu'],
  pageUrls: [PAGE_URL],
}
function page(text: string): Observation {
  return { url: PAGE_URL, finalUrl: PAGE_URL, status: 200, title: null, text, truncated: false, hash: 'h' }
}
function context(text: string): ScrapeContext {
  return { seed: SEED, pages: [page(text)], today: '2026-12-22', existing: null, warnings: [], fetch: async () => { throw new Error('no fetch') } }
}

describe('akuScraper', () => {
  test('reads the needs-sensitive assistance page', async () => {
    const text = readFileSync(new URL('../fixtures/scrapers/aku/financial-assistance.txt', import.meta.url), 'utf8')
    const result = await akuScraper.scrape(context(text))
    expect(result).not.toBeNull()
    const { draft, support } = result!
    expect(draft.funding.type).toBe('partial')
    expect(draft.funding.otherBenefits).toEqual([
      'Grant-in-aid',
      'Interest-free student loan with 5% annual administrative charge',
    ])
    expect(draft.eligibility.other.join(' ')).toMatch(/demonstrated need/i)
    expect(draft.cycles[0]!.apply.url).toBeNull()
    expect(support.some((f) => f.field === 'funding.otherBenefits' && /grant-in-aid/.test(f.quote))).toBe(true)
  })

  test('returns null on an unrelated page', async () => {
    await expect(akuScraper.scrape(context('Aga Khan University admissions home.'))).resolves.toBeNull()
  })
})
