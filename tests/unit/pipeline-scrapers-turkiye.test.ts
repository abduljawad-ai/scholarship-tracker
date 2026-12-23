import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { turkiyeScraper } from '../../scripts/pipeline/scrapers/turkiye'
import type { Observation, ResearchSeed } from '../../scripts/pipeline/agent/types'
import type { ScrapeContext } from '../../scripts/pipeline/scrapers/types'

const ANNOUNCEMENT = 'https://www.turkiyeburslari.gov.tr/announcements/turkiye-scholarships-2026-applications-121'
const PROGRAMS = 'https://www.turkiyeburslari.gov.tr/scholarshipsprograms'
const SEED: ResearchSeed = {
  seedId: 'turkiye',
  programId: 'turkiye-burslari',
  title: 'Türkiye Bursları',
  provider: 'Türkiye Bursları',
  country: 'Türkiye',
  officialUrl: ANNOUNCEMENT,
  officialHosts: ['turkiyeburslari.gov.tr'],
  pageUrls: [ANNOUNCEMENT, PROGRAMS],
}
function page(url: string, text: string): Observation {
  return { url, finalUrl: url, status: 200, title: null, text, truncated: false, hash: 'h' }
}
function context(pages: Observation[]): ScrapeContext {
  return { seed: SEED, pages, today: '2026-12-22', existing: null, warnings: [], fetch: async () => { throw new Error('no fetch') } }
}
function fixture(name: string): string {
  return readFileSync(new URL(`../fixtures/scrapers/turkiye/${name}`, import.meta.url), 'utf8')
}

describe('turkiyeScraper', () => {
  test('reads the 2026 window, levels, benefits and criteria', async () => {
    const result = await turkiyeScraper.scrape(context([page(ANNOUNCEMENT, fixture('announcements.txt')), page(PROGRAMS, fixture('programs.txt'))]))
    expect(result).not.toBeNull()
    const { draft, support } = result!
    expect(draft.fundedLevels).toEqual(['bachelor', 'master', 'phd'])
    expect(draft.cycles[0]!.label).toBe('2026')
    expect(draft.cycles[0]!.dates.opens).toBe('2026-01-10')
    expect(draft.cycles[0]!.dates.deadline).toBe('2026-02-20')
    expect(draft.funding.otherBenefits).toContain('tuition fee')
    expect(draft.eligibility.other.join(' ')).toMatch(/under the age of 30/)
    expect(support.some((f) => f.field === 'cycles[0].dates.deadline' && /20 February 2026/.test(f.quote))).toBe(true)
  })

  test('returns null on an unrelated page', async () => {
    await expect(turkiyeScraper.scrape(context([page(ANNOUNCEMENT, 'Some other page about scholarships.')]))).resolves.toBeNull()
  })
})
