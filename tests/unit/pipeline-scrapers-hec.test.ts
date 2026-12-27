import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { hecScraper } from '../../scripts/pipeline/scrapers/hec'
import type { Observation, ResearchSeed } from '../../scripts/pipeline/agent/types'
import type { ScrapeContext } from '../../scripts/pipeline/scrapers/types'

const BASE = 'https://www.hec.gov.pk/english/scholarshipsgrants'

const FIXTURES: Record<string, string> = {
  'nbs': 'hec-nbs',
  'ehsaas': 'hec-ehsaas',
  'gusp': 'hec-gusp',
  'iphdfp5000f': 'hec-iphdfp',
  'us-pakcorridor': 'hec-corridor',
  'ossp': 'hec-oss',
}

const SUBPAGE_NAMES = [
  'Eligibility-Criteria',
  'Financial-Support',
  'How-To-Apply',
  'How-to-Apply',
  'Supporting-Documents',
  'Scholarship-Award-Process',
  'Scholarships-covers',
  'Current-Status',
  'Terms-and-Conditions',
  'General-Instructions',
  'Specific-Instructions',
  'FAQ',
  'Documents',
  'Objectives',
]

function read(name: string): string {
  return readFileSync(new URL(`../fixtures/scrapers/hec/${name}.txt`, import.meta.url), 'utf8')
}

function observation(name: string, url: string): Observation {
  return { url, finalUrl: url, status: 200, title: null, text: read(name), truncated: false, hash: 'h' }
}

function seedFor(programId: string, title: string, provider: string, slug: string, path = 'default.aspx'): ResearchSeed {
  const officialUrl = `${BASE}/${slug}/Pages/${path}`
  return {
    seedId: programId,
    programId,
    title,
    provider,
    country: 'Pakistan',
    officialUrl,
    officialHosts: ['hec.gov.pk'],
    pageUrls: [officialUrl],
    sourceId: 'hec',
  }
}

function context(seed: ResearchSeed, fixtureName: string, extraFetches: Record<string, string> = {}): ScrapeContext & { fetched: string[] } {
  const fetched: string[] = []
  const pages = [observation(fixtureName, seed.officialUrl)]
  return {
    seed,
    pages,
    today: '2026-12-22',
    existing: null,
    fetched,
    warnings: [],
    fetch: async (url: string) => {
      fetched.push(url)
      const slug = url.match(/scholarshipsgrants\/(.+)\/Pages\/([^/]+)\.aspx/i)
      if (!slug) throw new Error(`unexpected url ${url}`)
      const name = extraFetches[url] ?? `hec-live-${slug[1]!.split('/').pop()}-${slug[2]}`
      if (!existsSync(new URL(`../fixtures/scrapers/hec/${name}.txt`, import.meta.url))) {
        throw new Error(`no fixture for ${url}`)
      }
      return observation(name, url)
    },
  }
}

describe('hecScraper', () => {
  test('reads NBS eligibility and stipend from the main and section pages', async () => {
    const seed = seedFor('hec-need-based', 'HEC Need-Based Scholarship', 'Higher Education Commission of Pakistan', 'NBS')
    const ctx = context(seed, 'hec-nbs')
    const result = await hecScraper.scrape(ctx)
    expect(result).not.toBeNull()
    const { draft, support } = result!
    expect(draft.title).toBe('HEC Need-Based Scholarship')
    expect(draft.fundedLevels).toEqual(['bachelor'])
    expect(draft.eligibility.minDegree).toBe('intermediate')
    expect(draft.funding.monthlyStipend).toBe(6000)
    expect(draft.funding.currency).toBe('PKR')
    expect(draft.eligibility.other.join(' ')).toMatch(/self-finance/i)
    expect(draft.guide.steps.length).toBeGreaterThan(0)
    expect(support.some((fact) => fact.field === 'funding.monthlyStipend' && /Rs\.6000/.test(fact.quote))).toBe(true)
    expect(ctx.fetched.join(' ')).toContain('Eligibility-Criteria.aspx')
    expect(ctx.fetched.join(' ')).toContain('Financial-Support.aspx')
  })

  test('reads GUSP domicile, age, stipend and session label', async () => {
    const seed = seedFor('hec-gwadar-undergraduate-scholarships', 'Award of scholarships to students from Gwadar', 'Higher Education Commission (HEC) Pakistan', 'GUSP')
    const ctx = context(seed, 'hec-gusp')
    const result = await hecScraper.scrape(ctx)
    expect(result).not.toBeNull()
    const { draft, support } = result!
    expect(draft.fundedLevels).toEqual(['bachelor'])
    expect(draft.eligibility.ageMax).toBe(22)
    expect(draft.funding.monthlyStipend).toBe(6000)
    expect(draft.funding.otherBenefits.join(' ')).toMatch(/120,000/)
    expect(draft.eligibility.other.join(' ')).toMatch(/domicile/i)
    expect(draft.cycles[0]!.label).toBe('Fall-2022, Spring-2023 and Fall-2023')
    expect(draft.cycles[0]!.apply.url).toBeNull()
    expect(support.some((fact) => fact.field === 'cycles[0].label')).toBe(true)
  })

  test('reads US-Pakistan corridor open status, apply link and eligibility', async () => {
    const seed = seedFor('hec-us-pakistan-knowledge-corridor', 'US-Pakistan Knowledge Corridor PhD Scholarship Program', 'Higher Education Commission (HEC) Pakistan', 'US-Pakcorridor')
    const ctx = context(seed, 'hec-corridor')
    const result = await hecScraper.scrape(ctx)
    expect(result).not.toBeNull()
    const { draft } = result!
    expect(draft.fundedLevels).toEqual(['phd'])
    expect(draft.eligibility.minDegree).toBe('bachelor')
    expect(draft.eligibility.other.join(' ')).toMatch(/PhD Degree are not eligible/i)
    expect(draft.cycles[0]!.status).toBe('open')
    expect(draft.cycles[0]!.apply.url).toBe('https://scholarship.hec.gov.pk/')
    expect(draft.guide.documents.join(' ')).toMatch(/Annex-I Deed of Agreement/i)
  })

  test('reads Ehsaas closed portal, Fall 2021 label and supporting documents', async () => {
    const seed = seedFor('higher-education-commission-hec-pakistan-bisp', 'BISP Undergraduate Scholarship', 'Higher Education Commission (HEC) Pakistan', 'Ehsaas')
    const ctx = context(seed, 'hec-ehsaas')
    const result = await hecScraper.scrape(ctx)
    expect(result).not.toBeNull()
    const { draft } = result!
    expect(draft.fundedLevels).toEqual(['bachelor'])
    expect(draft.cycles[0]!.status).toBe('closed')
    expect(draft.cycles[0]!.label).toBe('Fall 2021')
    expect(draft.cycles[0]!.apply.url).toBeNull()
    expect(draft.funding.otherBenefits.join(' ')).toMatch(/40,000/)
    expect(draft.guide.documents.join(' ')).toMatch(/Copy of applicant CNIC/i)
  })

  test('reads the Overseas Scholarships main page closed notice without fetching sections', async () => {
    const seed = seedFor('hec-overseas-scholarships-ms-phd', 'Overseas Scholarships for PhD in Selected Phase-III', 'Higher Education Commission (HEC)', 'OSSP')
    const ctx = context(seed, 'hec-oss')
    const result = await hecScraper.scrape(ctx)
    expect(result).not.toBeNull()
    const { draft } = result!
    expect(draft.cycles[0]!.status).toBe('closed')
    expect(ctx.fetched).toEqual([])
  })

  test('leaves the stipend unknown when the page lists several rates', async () => {
    const seed = seedFor('hec-indigenous-phd-5000-fellowships', 'Indigenous PhD Fellowship Program Phase-II', 'Higher Education Commission (HEC) Pakistan', 'IPHDFP5000F')
    const ctx = context(seed, 'hec-iphdfp')
    const result = await hecScraper.scrape(ctx)
    expect(result).not.toBeNull()
    const { draft } = result!
    expect(draft.fundedLevels).toEqual(['phd'])
    expect(draft.funding.monthlyStipend).toBeNull()
    expect(draft.eligibility.other.join(' ')).toMatch(/Pakistani\/AJK National/i)
    expect(draft.cycles[0]!.label).toBe('Spring/Fall 2019')
    expect(draft.guide.steps.join(' ')).toMatch(/eportal\.hec\.gov\.pk/)
  })

  test('reads CGSP deadline, portals, tuition and required documents', async () => {
    const seed = seedFor(
      'hec-chinese-government-scholarship-bilateral',
      'Chinese Government Scholarship Program 2027-28',
      'Higher Education Commission (HEC) Pakistan / China Scholarship Council, China',
      'lao/CGSP',
    )
    const base = `${BASE}/lao/CGSP/Pages`
    const extra = {
      [`${base}/Program-Offered.aspx`]: 'cgsp-program-offered',
      [`${base}/Eligibility-Criteria.aspx`]: 'cgsp-eligibility',
      [`${base}/Financial-Coverage.aspx`]: 'cgsp-financial',
      [`${base}/How-to-Apply.aspx`]: 'cgsp-how-to-apply',
      [`${base}/Required-Documents.aspx`]: 'cgsp-required-documents',
    }
    const ctx = context(seed, 'cgsp-default', extra)
    const result = await hecScraper.scrape(ctx)
    expect(result).not.toBeNull()
    const { draft, support } = result!
    expect(draft.fundedLevels).toEqual(['bachelor', 'master', 'phd'])
    expect(draft.applicantStages).toEqual(['intermediate', 'bachelor', 'master'])
    expect(draft.funding.tuitionCovered).toBe(true)
    expect(draft.funding.type).toBe('fully-funded')
    expect(draft.cycles[0]!.dates.deadline).toBe('2027-01-05')
    expect(draft.cycles[0]!.apply.url).toBe('https://scholarship.hec.gov.pk')
    expect(draft.guide.steps.join(' ')).toMatch(/Both HEC and CSC applications are mandatory/i)
    expect(draft.guide.documents.join(' ')).toMatch(/Notarized educational documents/i)
    expect(
      support.some(
        (fact) =>
          fact.field === 'cycles[0].dates.deadline' &&
          /05 JANUARY 2027/.test(fact.quote),
      ),
    ).toBe(true)
    expect(
      support.some(
        (fact) =>
          fact.field === 'cycles[0].apply.url' &&
          fact.sourceUrl.includes('How-to-Apply.aspx'),
      ),
    ).toBe(true)
  })

  test('returns null on a page with no HEC section layout', async () => {
    const seed = seedFor('hec-need-based', 'HEC Need-Based Scholarship', 'Higher Education Commission of Pakistan', 'NBS')
    const ctx: ScrapeContext = {
      seed,
      pages: [
        {
          url: seed.officialUrl,
          finalUrl: seed.officialUrl,
          status: 200,
          title: null,
          text: 'Applications close on 15 January 2027. Apply at https://apply.chevening.org/.',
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
    await expect(hecScraper.scrape(ctx)).resolves.toBeNull()
  })
})
