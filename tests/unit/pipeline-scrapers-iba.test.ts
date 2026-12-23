import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { ibaScraper } from '../../scripts/pipeline/scrapers/iba'
import type { Observation, ResearchSeed } from '../../scripts/pipeline/agent/types'
import type { ScrapeContext } from '../../scripts/pipeline/scrapers/types'

function fixture(name: string): string {
  return readFileSync(new URL(`../fixtures/scrapers/iba/${name}.txt`, import.meta.url), 'utf8')
}
function page(url: string, text: string): Observation {
  return { url, finalUrl: url, status: 200, title: null, text, truncated: false, hash: 'h' }
}
function context(url: string, text: string, title: string): ScrapeContext {
  const seed: ResearchSeed = {
    seedId: title,
    programId: title,
    title,
    provider: 'Test provider',
    country: 'Pakistan',
    officialUrl: url,
    officialHosts: ['iba.edu.pk', 'iba-suk.edu.pk'],
    pageUrls: [url],
  }
  return { seed, pages: [page(url, text)], today: '2026-12-22', existing: null, warnings: [], fetch: async () => { throw new Error('no fetch') } }
}

describe('ibaScraper', () => {
  test('reads the Sukkur IBA NTHP page', async () => {
    const url = 'https://nthp.iba-suk.edu.pk/'
    const result = await ibaScraper.scrape(context(url, fixture('sukkur-nthp'), 'sukkur-iba-nthp'))
    expect(result).not.toBeNull()
    const { draft, support } = result!
    expect(draft.fundedLevels).toEqual(['bachelor'])
    expect(draft.funding.type).toBe('fully-funded')
    expect(draft.cycles[0]!.label).toBe('2027')
    expect(draft.cycles[0]!.status).toBe('open')
    expect(support.some((f) => f.field === 'cycles[0].status' && /ADMISSION OPEN NOW/.test(f.quote))).toBe(true)
  })

  test('reads both IBA Karachi NTHP cycles', async () => {
    const url = 'https://nthp.iba.edu.pk/'
    const result = await ibaScraper.scrape(context(url, fixture('karachi-nthp'), 'iba-karachi-nthp'))
    expect(result).not.toBeNull()
    const { draft } = result!
    expect(draft.fundedLevels).toEqual(['bachelor'])
    expect(draft.applicantStages).toEqual(['intermediate'])
    expect(draft.eligibility.minMarks).toBe('80%')
    expect(draft.cycles.map((c) => c.label)).toEqual(['2027', '2028'])
    expect(draft.cycles[0]!.dates.opens).toBe('2026-10-07')
    expect(draft.cycles[0]!.dates.deadline).toBe('2027-12-15')
    expect(draft.cycles[1]!.dates.deadline).toBe('2027-02-01')
    expect(draft.cycles[0]!.apply.url).toBe('https://talenthunt.iba.edu.pk/')
  })

  test('reads the IBA Karachi financial assistance page', async () => {
    const url = 'https://www.iba.edu.pk/financialassistance/'
    const result = await ibaScraper.scrape(context(url, fixture('karachi-financial-assistance'), 'iba-karachi-financial-assistance'))
    expect(result).not.toBeNull()
    const { draft } = result!
    expect(draft.funding.otherBenefits).toEqual([
      'Fee Installment Plan',
      'Qarz-e-Hasna (interest-free loans)',
      'Need-based scholarships',
      'Bridge financing',
    ])
    expect(draft.cycles[0]!.dates.deadline).toBeNull()
  })

  test('returns null on an unrelated page', async () => {
    const url = 'https://www.iba.edu.pk/'
    await expect(ibaScraper.scrape(context(url, 'Welcome to IBA.', 'other'))).resolves.toBeNull()
  })
})
