import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { erasmusScraper } from '../../scripts/pipeline/scrapers/erasmus'
import type { Observation, ResearchSeed } from '../../scripts/pipeline/agent/types'
import type { ScrapeContext } from '../../scripts/pipeline/scrapers/types'

const PAGE_URL =
  'https://erasmus-plus.ec.europa.eu/opportunities/individuals/students/erasmus-mundus-joint-masters'

const SEED: ResearchSeed = {
  seedId: 'erasmus',
  programId: 'erasmus-mundus-joint-masters',
  title: 'Erasmus Mundus Joint Masters',
  provider: 'European Commission (Erasmus Mundus)',
  country: 'European Union',
  officialUrl: PAGE_URL,
  officialHosts: ['eacea.ec.europa.eu', 'ec.europa.eu'],
  pageUrls: [PAGE_URL],
}

function page(text: string): Observation {
  return { url: PAGE_URL, finalUrl: PAGE_URL, status: 200, title: null, text, truncated: false, hash: 'h' }
}

function context(text: string): ScrapeContext {
  return {
    seed: SEED,
    pages: [page(text)],
    today: '2026-12-22',
    existing: null,
    warnings: [],
    fetch: async () => {
      throw new Error('Erasmus pages must not fetch extra pages')
    },
  }
}

describe('erasmusScraper', () => {
  test('reads the master level, bachelor entry and scholarship benefits', async () => {
    const text = readFileSync(
      new URL('../fixtures/scrapers/erasmus/emjm.txt', import.meta.url),
      'utf8',
    )
    const result = await erasmusScraper.scrape(context(text))
    expect(result).not.toBeNull()
    const { draft, support } = result!
    expect(draft.fundedLevels).toEqual(['master'])
    expect(draft.applicantStages).toEqual(['bachelor'])
    expect(draft.eligibility.minDegree).toBe('bachelor')
    expect(draft.funding.type).toBe('fully-funded')
    expect(draft.funding.tuitionCovered).toBe(true)
    expect(draft.funding.otherBenefits).toEqual(['travel', 'visa', 'a living allowance'])
    expect(draft.guide.steps.join(' ')).toMatch(/apply directly to the institution/i)
    expect(draft.guide.steps.join(' ')).toMatch(/course catalogue/i)
    expect(draft.guide.timeline.join(' ')).toMatch(/October and January/i)
    expect(draft.guide.tips.join(' ')).toMatch(/Erasmus Mundus Association/i)
    expect(draft.cycles[0]!.status).toBeNull()
    expect(draft.cycles[0]!.label).toBeNull()
    expect(draft.cycles[0]!.dates.deadline).toBeNull()
    expect(draft.cycles[0]!.apply.url).toBeNull()
    expect(
      support.some(
        (fact) => fact.field === 'applicantStages' && /bachelor/i.test(fact.quote),
      ),
    ).toBe(true)
    expect(
      support.some(
        (fact) => fact.field === 'funding.type' && /full scholarships/i.test(fact.quote),
      ),
    ).toBe(true)
  })

  test('returns null on a synthetic page without the Erasmus Mundus layout', async () => {
    const text =
      'Applications close on 15 January 2027. Apply at https://apply.chevening.org/. ' +
      'The scholarship covers tuition and a monthly stipend.'
    await expect(erasmusScraper.scrape(context(text))).resolves.toBeNull()
  })
})
