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
    // The FAQ alone carries a typo on the cycle 2027 deadline. With the
    // application-process pages in the read set, the official key dates win.
    const faq = page(url, fixture('karachi-nthp'))
    const fall2027 = page(
      'https://nthp.iba.edu.pk/application-process-fall2027.php',
      fixture('karachi-application-process-fall2027'),
    )
    const fall2028 = page(
      'https://nthp.iba.edu.pk/application-process-fall2028.php',
      fixture('karachi-application-process-fall2028'),
    )
    const withProcess = {
      seed: context(url, fixture('karachi-nthp'), 'iba-karachi-nthp').seed,
      pages: [faq, fall2027, fall2028],
      today: '2026-12-26',
      existing: null,
      warnings: [],
      fetch: async () => { throw new Error('no fetch') },
    }
    const corrected = await ibaScraper.scrape(withProcess)
    expect(corrected).not.toBeNull()
    const cycle2027 = corrected!.draft.cycles[0]!
    const cycle2028 = corrected!.draft.cycles[1]!
    expect(cycle2027.dates.opens).toBe('2026-10-07')
    expect(cycle2027.dates.deadline).toBe('2026-12-15')
    expect(cycle2027.dates.resultsDate).toBe('2027-02-01')
    expect(cycle2027.apply.url).toBe('https://talenthunt.iba.edu.pk/')
    expect(cycle2028.dates.opens).toBe('2026-10-07')
    expect(cycle2028.dates.deadline).toBe('2027-02-01')
    expect(cycle2028.dates.resultsDate).toBeNull()
    const deadlineQuote = corrected!.support.find(
      (fact) => fact.field === 'cycles[0].dates.deadline',
    )
    expect(deadlineQuote?.sourceUrl).toContain('application-process-fall2027')
    expect(deadlineQuote?.quote).toContain('15th December 2026')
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
