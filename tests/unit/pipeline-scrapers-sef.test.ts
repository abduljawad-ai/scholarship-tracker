import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { sefScraper } from '../../scripts/pipeline/scrapers/sef'
import type { Observation, ResearchSeed } from '../../scripts/pipeline/agent/types'
import type { ScrapeContext } from '../../scripts/pipeline/scrapers/types'

const PAGE_URL = 'https://www.sef.org.pk/scholarship'
const SEED: ResearchSeed = {
  seedId: 'sindh-matric',
  programId: 'sindh-matric-scholarship',
  title: 'Sindh School Education Scholarship Program (SSESP)',
  provider: 'Sindh Education Foundation, Government of Sindh',
  country: 'Pakistan',
  officialUrl: PAGE_URL,
  officialHosts: ['sef.org.pk'],
  pageUrls: [PAGE_URL],
}
function page(text: string): Observation {
  return { url: PAGE_URL, finalUrl: PAGE_URL, status: 200, title: null, text, truncated: false, hash: 'h' }
}
function context(text: string): ScrapeContext {
  return { seed: SEED, pages: [page(text)], today: '2026-12-22', existing: null, warnings: [], fetch: async () => { throw new Error('no fetch') } }
}

describe('sefScraper', () => {
  test('reads the Class VIII deadline and levels', async () => {
    const text = readFileSync(new URL('../fixtures/scrapers/sef/matric.txt', import.meta.url), 'utf8')
    const result = await sefScraper.scrape(context(text))
    expect(result).not.toBeNull()
    const { draft, support } = result!
    expect(draft.fundedLevels).toEqual(['matric', 'intermediate'])
    expect(draft.applicantStages).toEqual(['grade-8'])
    expect(draft.funding.type).toBe('fully-funded')
    expect(draft.cycles[0]!.label).toBe('2026-27')
    expect(draft.cycles[0]!.dates.deadline).toBe('2026-02-25')
    expect(draft.cycles[0]!.status).toBe('closed')
    expect(draft.cycles[0]!.apply.url).toBeNull()
    expect(support.some((f) => f.field === 'cycles[0].dates.deadline' && /25 February 2026/.test(f.quote))).toBe(true)
  })

  test('returns null on an unrelated page', async () => {
    await expect(sefScraper.scrape(context('Some other page about scholarships.'))).resolves.toBeNull()
  })
})
