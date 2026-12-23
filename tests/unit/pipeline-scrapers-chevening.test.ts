import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { cheveningScraper } from '../../scripts/pipeline/scrapers/chevening'
import type { Observation, ResearchSeed } from '../../scripts/pipeline/agent/types'
import type { ScrapeContext } from '../../scripts/pipeline/scrapers/types'

const PAGE_URL = 'https://www.chevening.org/scholarship/pakistan/'

const SEED: ResearchSeed = {
  seedId: 'chevening',
  programId: 'chevening-pakistan',
  title: 'Chevening Scholarships (Pakistan)',
  provider: 'UK Foreign, Commonwealth and Development Office',
  country: 'United Kingdom',
  officialUrl: PAGE_URL,
  officialHosts: ['chevening.org'],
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
      throw new Error('Chevening pages must not fetch extra pages')
    },
  }
}

describe('cheveningScraper', () => {
  test('reads the closed Pakistan cycle, master level and application steps', async () => {
    const text = readFileSync(
      new URL('../fixtures/scrapers/chevening/pakistan.txt', import.meta.url),
      'utf8',
    )
    const result = await cheveningScraper.scrape(context(text))
    expect(result).not.toBeNull()
    const { draft, support } = result!
    expect(draft.title).toBe('Chevening Scholarships (Pakistan)')
    expect(draft.fundedLevels).toEqual(['master'])
    expect(draft.cycles[0]!.status).toBe('closed')
    expect(draft.cycles[0]!.label).toBe('2027-2028')
    expect(draft.cycles[0]!.dates.deadline).toBeNull()
    expect(draft.cycles[0]!.apply.url).toBeNull()
    expect(draft.guide.steps.join(' ')).toMatch(/Meet our eligibility criteria/i)
    expect(draft.guide.steps.join(' ')).toMatch(/email address and phone number/i)
    expect(draft.guide.tips.join(' ')).toMatch(/partner awards/i)
    expect(
      support.some(
        (fact) => fact.field === 'cycles[0].status' && /now closed/i.test(fact.quote),
      ),
    ).toBe(true)
    expect(
      support.some(
        (fact) => fact.field === 'cycles[0].label' && /2027-2028/.test(fact.quote),
      ),
    ).toBe(true)
    expect(
      support.some(
        (fact) => fact.field === 'fundedLevels' && /master/i.test(fact.quote),
      ),
    ).toBe(true)
  })

  test('returns null on a synthetic page without the Chevening country layout', async () => {
    const text =
      'Applications close on 15 January 2027. Apply at https://apply.chevening.org/. ' +
      'The scholarship covers tuition and a monthly stipend.'
    await expect(cheveningScraper.scrape(context(text))).resolves.toBeNull()
  })
})
