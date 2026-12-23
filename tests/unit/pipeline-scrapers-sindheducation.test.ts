import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { sindhEducationScraper } from '../../scripts/pipeline/scrapers/sindheducation'
import type { Observation, ResearchSeed } from '../../scripts/pipeline/agent/types'
import type { ScrapeContext } from '../../scripts/pipeline/scrapers/types'

const PAGE_URL = 'https://sindheducation.gov.pk/pages.jsp?page=GirlsStipendProgram-Overcomingabarriertofemaleeducation'
const SEED: ResearchSeed = {
  seedId: 'sindh-girls-stipend',
  programId: 'sindh-girls-stipend',
  title: 'Girls Stipend Program',
  provider: 'School Education and Literacy Department, Government of Sindh',
  country: 'Pakistan',
  officialUrl: PAGE_URL,
  officialHosts: ['sindheducation.gov.pk'],
  pageUrls: [PAGE_URL],
}
function page(text: string): Observation {
  return { url: PAGE_URL, finalUrl: PAGE_URL, status: 200, title: null, text, truncated: false, hash: 'h' }
}
function context(text: string): ScrapeContext {
  return { seed: SEED, pages: [page(text)], today: '2026-12-22', existing: null, warnings: [], fetch: async () => { throw new Error('no fetch') } }
}

describe('sindhEducationScraper', () => {
  test('reads the Classes VI–X stipend page', async () => {
    const text = readFileSync(new URL('../fixtures/scrapers/sindheducation/girls-stipend.txt', import.meta.url), 'utf8')
    const result = await sindhEducationScraper.scrape(context(text))
    expect(result).not.toBeNull()
    const { draft, support } = result!
    expect(draft.fundedLevels).toEqual(['grade-6', 'grade-7', 'grade-8', 'matric'])
    expect(draft.funding.type).toBe('stipend')
    expect(draft.funding.currency).toBe('PKR')
    expect(draft.cycles[0]!.dates.deadline).toBeNull()
    expect(draft.cycles[0]!.apply.url).toBeNull()
    expect(support.some((f) => f.field === 'fundedLevels' && /Class VI/.test(f.quote))).toBe(true)
  })

  test('returns null on an unrelated page', async () => {
    await expect(sindhEducationScraper.scrape(context('Welcome to the department.'))).resolves.toBeNull()
  })
})
