import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { cscScraper } from '../../scripts/pipeline/scrapers/csc'
import type { Observation, ResearchSeed } from '../../scripts/pipeline/agent/types'
import type { ScrapeContext } from '../../scripts/pipeline/scrapers/types'

function read(name: string): string {
  return readFileSync(new URL(`../fixtures/scrapers/csc/${name}.txt`, import.meta.url), 'utf8')
}

function observation(name: string, url: string): Observation {
  return { url, finalUrl: url, status: 200, title: null, text: read(name), truncated: false, hash: 'h' }
}

function seedFor(input: {
  sourceId: string
  programId: string
  title: string
  provider: string
  url: string
}): ResearchSeed {
  return {
    seedId: input.sourceId,
    programId: input.programId,
    title: input.title,
    provider: input.provider,
    country: 'United Kingdom',
    officialUrl: input.url,
    officialHosts: ['fcdo.gov.uk'],
    pageUrls: [input.url],
    sourceId: input.sourceId,
  }
}

function context(seed: ResearchSeed, fixture: string): ScrapeContext {
  return {
    seed,
    pages: [observation(fixture, seed.officialUrl)],
    today: '2026-12-22',
    existing: null,
    warnings: [],
    fetch: async () => {
      throw new Error('CSC pages must not fetch extra pages')
    },
  }
}

const MASTERS_URL =
  'https://cscuk.fcdo.gov.uk/scholarships/commonwealth-masters-scholarships/'
const PHD_URL =
  'https://cscuk.fcdo.gov.uk/scholarships/commonwealth-phd-scholarships-for-least-developed-countries-and-vulnerable-states/'
const SHARED_URL =
  'https://cscuk.fcdo.gov.uk/scholarships/commonwealth-shared-scholarships/'

describe('cscScraper', () => {
  test('reads the closed Master’s cycle, deadline, stipend and documents', async () => {
    const seed = seedFor({
      sourceId: 'commonwealth-masters-scholarships-uk',
      programId: 'commonwealth-masters-scholarships-uk',
      title: 'Commonwealth Master’s Scholarships',
      provider: 'Commonwealth Scholarship Commission in the UK (CSC UK)',
      url: MASTERS_URL,
    })
    const result = await cscScraper.scrape(context(seed, 'csc-masters'))
    expect(result).not.toBeNull()
    const { draft, support } = result!
    expect(draft.title).toBe('Commonwealth Master’s Scholarships')
    expect(draft.fundedLevels).toEqual(['master'])
    expect(draft.applicantStages).toEqual(['bachelor'])
    expect(draft.eligibility.nationalities).toEqual(['PK'])
    expect(draft.eligibility.other.join(' ')).toMatch(/upper second-class/i)
    expect(draft.eligibility.other.join(' ')).toMatch(/no age limit/i)
    expect(draft.funding.type).toBe('fully-funded')
    expect(draft.funding.tuitionCovered).toBe(true)
    expect(draft.funding.monthlyStipend).toBe(1712)
    expect(draft.funding.currency).toBe('GBP')
    expect(draft.funding.otherBenefits.join(' ')).toMatch(/tuition fees/i)
    expect(draft.funding.otherBenefits.join(' ')).toMatch(/airfare/i)
    expect(draft.guide.documents.join(' ')).toMatch(/Full transcripts/i)
    expect(draft.guide.documents.join(' ')).toMatch(/References from at least two/i)
    expect(draft.guide.steps.join(' ')).toMatch(/CSC Central/)
    expect(draft.guide.tips.length).toBeGreaterThan(0)
    expect(draft.cycles[0]!.status).toBe('closed')
    expect(draft.cycles[0]!.label).toBe('2027/28')
    expect(draft.cycles[0]!.dates.deadline).toBe('2026-10-20')
    expect(draft.cycles[0]!.apply.url).toBeNull()
    expect(
      support.some(
        (fact) =>
          fact.field === 'cycles[0].dates.deadline' && /closing date/i.test(fact.quote),
      ),
    ).toBe(true)
    expect(
      support.some(
        (fact) => fact.field === 'funding.monthlyStipend' && /£1,712/.test(fact.quote),
      ),
    ).toBe(true)
    expect(
      support.some((fact) => fact.field === 'eligibility.nationalities' && /Pakistan/.test(fact.quote)),
    ).toBe(true)
  })

  test('reads the PhD page and its supervisor supporting statement', async () => {
    const seed = seedFor({
      sourceId: 'commonwealth-phd-scholarships-uk',
      programId: 'commonwealth-scholarship-commission-in-the-uk-csc-uk',
      title: 'Commonwealth PhD Scholarships for Least Developed Countries and Vulnerable States',
      provider: 'Commonwealth Scholarship Commission in the UK',
      url: PHD_URL,
    })
    const result = await cscScraper.scrape(context(seed, 'csc-phd'))
    expect(result).not.toBeNull()
    const { draft } = result!
    expect(draft.fundedLevels).toEqual(['phd'])
    expect(draft.applicantStages).toEqual(['bachelor'])
    expect(draft.eligibility.other.join(' ')).toMatch(/Not be registered for a PhD/i)
    expect(draft.guide.documents.join(' ')).toMatch(/supporting statement/i)
    expect(draft.cycles[0]!.status).toBe('closed')
    expect(draft.cycles[0]!.dates.deadline).toBe('2026-10-20')
    expect(draft.funding.monthlyStipend).toBe(1712)
    expect(draft.funding.currency).toBe('GBP')
  })

  test('reads the Shared page full deadline and eligibility', async () => {
    const seed = seedFor({
      sourceId: 'commonwealth-shared-scholarships-uk',
      programId: 'commonwealth-shared-scholarships',
      title: 'Commonwealth Shared Scholarships',
      provider: 'Commonwealth Scholarship Commission in the UK',
      url: SHARED_URL,
    })
    const result = await cscScraper.scrape(context(seed, 'csc-shared'))
    expect(result).not.toBeNull()
    const { draft } = result!
    expect(draft.fundedLevels).toEqual(['master'])
    expect(draft.eligibility.other.join(' ')).toMatch(/high income country/i)
    expect(draft.guide.documents.join(' ')).toMatch(/Full transcripts/i)
    expect(draft.cycles[0]!.status).toBe('closed')
    expect(draft.cycles[0]!.label).toBe('2027/28')
    expect(draft.cycles[0]!.dates.deadline).toBe('2026-12-10')
    expect(draft.cycles[0]!.apply.url).toBeNull()
  })

  test('returns null on a synthetic page without the CSC layout', async () => {
    const seed = seedFor({
      sourceId: 'commonwealth-masters-scholarships-uk',
      programId: 'commonwealth-masters-scholarships-uk',
      title: 'Commonwealth Master’s Scholarships',
      provider: 'Commonwealth Scholarship Commission in the UK (CSC UK)',
      url: MASTERS_URL,
    })
    const ctx: ScrapeContext = {
      seed,
      pages: [
        {
          url: seed.officialUrl,
          finalUrl: seed.officialUrl,
          status: 200,
          title: null,
          text: 'Applications close on 15 January 2027. Apply at https://apply.chevening.org/. The scholarship covers tuition and a monthly stipend.',
          truncated: false,
          hash: 'h',
        },
      ],
      today: '2026-12-22',
      existing: null,
      warnings: [],
      fetch: async () => {
        throw new Error('must not fetch')
      },
    }
    await expect(cscScraper.scrape(ctx)).resolves.toBeNull()
  })
})
