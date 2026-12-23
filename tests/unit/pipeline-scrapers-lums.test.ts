import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { lumsScraper } from '../../scripts/pipeline/scrapers/lums'
import type { Observation, ResearchSeed } from '../../scripts/pipeline/agent/types'
import type { ScrapeContext } from '../../scripts/pipeline/scrapers/types'

function page(url: string, text: string): Observation {
  return { url, finalUrl: url, status: 200, title: null, text, truncated: false, hash: 'h' }
}
function context(url: string, text: string, sourceId: string): ScrapeContext {
  const seed: ResearchSeed = {
    seedId: sourceId,
    programId: sourceId,
    title: 'LUMS',
    provider: 'LUMS',
    country: 'Pakistan',
    officialUrl: url,
    officialHosts: ['lums.edu.pk'],
    pageUrls: [url],
  }
  return { seed, pages: [page(url, text)], today: '2026-12-22', existing: null, warnings: [], fetch: async () => { throw new Error('no fetch') } }
}

describe('lumsScraper', () => {
  test('reads the NOP page timeline and application step', async () => {
    const url = 'https://nop.lums.edu.pk/'
    const text = readFileSync(new URL('../fixtures/scrapers/lums/nop.txt', import.meta.url), 'utf8')
    const result = await lumsScraper.scrape(context(url, text, 'lums-national-outreach-programme'))
    expect(result).not.toBeNull()
    const { draft, support } = result!
    expect(draft.fundedLevels).toEqual(['bachelor'])
    expect(draft.applicantStages).toEqual(['matric', 'intermediate'])
    expect(draft.cycles[0]!.label).toBe('2027-28')
    expect(draft.cycles[0]!.dates.opens).toBe('2026-11-15')
    expect(draft.cycles[0]!.dates.deadline).toBe('2027-02-23')
    expect(draft.cycles[0]!.apply.url).toBe('https://nop.lums.edu.pk')
    expect(draft.guide.steps.join(' ')).toMatch(/NOP Online Application/)
    expect(support.some((f) => f.field === 'cycles[0].dates.deadline' && /Feb\. 23rd, 2027/.test(f.quote))).toBe(true)
  })

  test('returns null on the LUMS financial-aid page with no programme text', async () => {
    const url = 'https://lums.edu.pk/financial-aid'
    const text = readFileSync(new URL('../fixtures/scrapers/lums/financial-aid.txt', import.meta.url), 'utf8')
    await expect(lumsScraper.scrape(context(url, text, 'lums-financial-aid-program'))).resolves.toBeNull()
  })

  test('returns null on an unrelated page', async () => {
    await expect(lumsScraper.scrape(context('https://lums.edu.pk/', 'LUMS home page.', 'other'))).resolves.toBeNull()
  })
})
