import { describe, expect, test, vi } from 'vitest'
import type { Observation, ProgramDraft, SourceNote, SupportFact } from '../../scripts/pipeline/agent/types'
import {
  applyVerifierFixes,
  buildVerifyRequest,
  coerceFix,
  computePassedFields,
  structuredFields,
  verifyProgram,
  verifyRoutingFor,
} from '../../scripts/pipeline/verifier'
import { ProvidersExhaustedError } from '../../scripts/pipeline/router'
import type { AiResponse, Router } from '../../scripts/pipeline/types'

const PAGE_URL = 'https://www.chevening.org/scholarship/pakistan/'

const DRAFT: ProgramDraft = {
  title: 'Chevening Scholarship',
  provider: 'Chevening',
  providerType: 'org',
  country: 'Pakistan',
  fundedLevels: ['master'],
  applicantStages: ['bachelor'],
  fields: ['All subjects'],
  eligibility: {
    nationalities: ['PK'],
    ageMax: null,
    minDegree: null,
    minMarks: null,
    englishTest: 'IELTS',
    experienceYears: null,
    other: [],
  },
  funding: {
    type: 'fully-funded',
    tuitionCovered: true,
    monthlyStipend: null,
    currency: 'GBP',
    otherBenefits: [],
  },
  guide: { steps: [], documents: [], tips: [], timeline: [] },
  cycles: [
    {
      label: '2027/28',
      status: 'upcoming',
      dates: { opens: null, deadline: '2027-01-15', resultsDate: null, studyStart: null },
      apply: { url: 'https://apply.chevening.org/', portalName: null, fee: null },
    },
  ],
  sources: [{ url: PAGE_URL, title: null, lastVerified: '2026-12-01' }],
}

const SUPPORT: SupportFact[] = [
  { field: 'cycles[0].dates.deadline', value: '2027-01-15', sourceUrl: PAGE_URL, quote: 'close on 15 January 2027' },
]
const SOURCES: SourceNote[] = [{ url: PAGE_URL, title: null, parentUrl: null, class: 'official-provider' }]
const EXCERPTS: Observation[] = [
  { url: PAGE_URL, finalUrl: PAGE_URL, status: 200, title: null, text: 'Applications close on 15 January 2027.', truncated: false },
]

function fakeRouter(
  answer: unknown,
  available: string[] = ['cloudflare'],
  providerId = 'cloudflare',
): Router {
  return {
    available: (task) => (task === 'verify' ? (available as never) : []),
    complete: vi.fn(async (): Promise<AiResponse> => {
      if (available.length === 0) throw new ProvidersExhaustedError('No capacity')
      return {
        text: JSON.stringify(answer),
        providerId: providerId as never,
        model: 'test',
        keyLabel: `${providerId}:1`,
      }
    }),
  }
}

function deps(router: Router, overrides: Record<string, unknown> = {}) {
  return {
    router,
    draft: DRAFT,
    support: SUPPORT,
    sources: SOURCES,
    excerpts: EXCERPTS,
    researchProvider: 'gemini' as const,
    promptsDir: new URL('../../pipeline/prompts', import.meta.url).pathname,
    today: '2026-12-01',
    ...overrides,
  }
}

describe('verifyRoutingFor', () => {
  test('excludes the research provider and never uses Groq', () => {
    expect(verifyRoutingFor('gemini')).toEqual(['cloudflare', 'openrouter'])
    expect(verifyRoutingFor('groq')).toEqual(['cloudflare', 'openrouter', 'gemini'])
    expect(verifyRoutingFor('cloudflare')).toEqual(['openrouter', 'gemini'])
    expect(verifyRoutingFor('gemini')).not.toContain('groq')
  })
})

describe('structuredFields', () => {
  test('lists non-empty guide lists', () => {
    const withGuide = {
      ...DRAFT,
      guide: { ...DRAFT.guide, steps: ['Apply online'], tips: ['Keep the receipt'] },
    }
    const fields = structuredFields(withGuide)
    expect(fields).toContain('guide.steps')
    expect(fields).toContain('guide.tips')
    expect(fields).not.toContain('guide.documents')
  })

  test('lists details when the draft has blocks', () => {
    const withDetails = {
      ...DRAFT,
      details: [{ type: 'paragraph' as const, text: 'Selection is based on marks.' }],
    }
    expect(structuredFields(withDetails)).toContain('details')
    expect(structuredFields(DRAFT)).not.toContain('details')
  })

  test('lists every non-null structured field', () => {
    const fields = structuredFields(DRAFT)
    expect(fields).toContain('cycles[0].dates.deadline')
    expect(fields).toContain('cycles[0].apply.url')
    expect(fields).toContain('eligibility.englishTest')
    expect(fields).toContain('funding.type')
    expect(fields).not.toContain('cycles[0].dates.opens')
    expect(fields).not.toContain('eligibility.ageMax')
  })
})

describe('applyVerifierFixes', () => {
  test('writes a fix for a path that exists', () => {
    const next = applyVerifierFixes(DRAFT, { 'cycles[0].dates.deadline': '2027-02-01' })
    expect(next.cycles[0]!.dates.deadline).toBe('2027-02-01')
  })

  test('ignores a fix for a path that does not exist', () => {
    const next = applyVerifierFixes(DRAFT, { 'cycles[9].dates.deadline': '2027-02-01' })
    expect(next.cycles[0]!.dates.deadline).toBe('2027-01-15')
  })

  test('clears an array fix to empty instead of null', () => {
    const next = applyVerifierFixes(DRAFT, { fundedLevels: null })
    expect(next.fundedLevels).toEqual([])
    // The shape still holds: counting passed fields must not throw.
    expect(() => structuredFields(next)).not.toThrow()
    expect(structuredFields(next)).not.toContain('fundedLevels')
  })

  test('never nulls a whole cycle', () => {
    const next = applyVerifierFixes(DRAFT, { 'cycles[0]': null })
    expect(next.cycles).toHaveLength(1)
  })
})

describe('coerceFix', () => {
  test('normalises a written date and drops an ambiguous one', () => {
    expect(coerceFix('cycles[0].dates.deadline', '15 November 2026')).toEqual({
      ok: true,
      value: '2026-11-15',
    })
    expect(coerceFix('cycles[0].dates.deadline', '15/11/2026')).toEqual({ ok: false })
  })

  test('refuses to collapse a range into a number', () => {
    expect(coerceFix('eligibility.experienceYears', '8-18 years')).toEqual({ ok: false })
    expect(coerceFix('funding.monthlyStipend', 'PKR 10,000')).toEqual({
      ok: true,
      value: 10000,
    })
  })

  test('normalises provider vocabulary and rejects an unknown level', () => {
    expect(coerceFix('fundedLevels', ['Undergraduate'])).toEqual({
      ok: true,
      value: ['bachelor'],
    })
    expect(coerceFix('eligibility.minDegree', '16 years of education')).toEqual({ ok: false })
    expect(coerceFix('funding.type', 'Fully Funded')).toEqual({
      ok: true,
      value: 'fully-funded',
    })
  })

  test('a dropped fix is not counted as a passed field', () => {
    const passed = computePassedFields(
      DRAFT,
      [{ field: 'eligibility.experienceYears', problem: 'range, not a number' }],
      { 'eligibility.experienceYears': '8-18 years' },
    )
    expect(passed).not.toContain('eligibility.experienceYears')
  })
})

describe('computePassedFields', () => {
  test('removes flagged fields and adds fixed fields', () => {
    const passed = computePassedFields(
      DRAFT,
      [{ field: 'cycles[0].dates.deadline', problem: 'wrong' }],
      { 'cycles[0].dates.deadline': '2027-02-01' },
    )
    expect(passed).toContain('cycles[0].dates.deadline')
    expect(passed).toContain('cycles[0].apply.url')
  })

  test('a flagged field with no fix is not passed', () => {
    const passed = computePassedFields(DRAFT, [
      { field: 'cycles[0].dates.deadline', problem: 'wrong' },
    ], {})
    expect(passed).not.toContain('cycles[0].dates.deadline')
  })
})

describe('buildVerifyRequest', () => {
  test('embeds the draft, support, sources, and excerpts', () => {
    const request = buildVerifyRequest({
      draft: DRAFT,
      support: SUPPORT,
      sources: SOURCES,
      excerpts: EXCERPTS,
      promptsDir: new URL('../../pipeline/prompts', import.meta.url).pathname,
    })
    expect(request.task).toBe('verify')
    expect(request.user).toContain('2027-01-15')
    expect(request.user).toContain('chevening.org')
  })
})

describe('verifyProgram', () => {
  test('passes a clean draft', async () => {
    const result = await verifyProgram(deps(fakeRouter({ ok: true, problems: [], fixes: {} })))

    expect(result.ok).toBe(true)
    expect(result.provider).toBe('cloudflare')
    expect(result.passedFields).toContain('cycles[0].dates.deadline')
  })

  test('removes a flagged field even when it has support', async () => {
    const result = await verifyProgram(
      deps(
        fakeRouter({
          ok: false,
          problems: [{ field: 'cycles[0].dates.deadline', problem: 'page says 2027-01-15' }],
          fixes: {},
        }),
      ),
    )

    expect(result.ok).toBe(false)
    expect(result.passedFields).not.toContain('cycles[0].dates.deadline')
  })

  test('applies a supported fix and passes the fixed field', async () => {
    const result = await verifyProgram(
      deps(
        fakeRouter({
          ok: false,
          problems: [{ field: 'cycles[0].dates.deadline', problem: 'page says 2027-01-15' }],
          fixes: { 'cycles[0].dates.deadline': '2027-01-15' },
        }),
      ),
    )

    expect(result.ok).toBe(false) // the problem list is still non-empty
    expect(result.passedFields).toContain('cycles[0].dates.deadline')
    expect(result.fixes['cycles[0].dates.deadline']).toBe('2027-01-15')
  })

  test('falls back to the research provider with a same-provider-key warning', async () => {
    const result = await verifyProgram(
      deps(fakeRouter({ ok: true, problems: [], fixes: {} }, ['gemini'], 'gemini'), {
        researchProvider: 'gemini',
      }),
    )

    expect(result.provider).toBe('gemini')
    expect(result.warning).toBe('same-provider-key')
  })

  test('reports no-verifier when nothing is ready', async () => {
    const result = await verifyProgram(deps(fakeRouter({ ok: true }, [])))

    expect(result.warning).toContain('no-verifier')
    expect(result.ok).toBe(false)
  })

  test('a repair callback runs once on problems', async () => {
    const repair = vi.fn(async () => structuredClone(DRAFT))
    const result = await verifyProgram(
      deps(
        fakeRouter({
          ok: false,
          problems: [{ field: 'cycles[0].dates.deadline', problem: 'wrong' }],
          fixes: {},
        }),
        { repair },
      ),
    )

    expect(repair).toHaveBeenCalledTimes(1)
    expect(result.passedFields).not.toContain('cycles[0].dates.deadline')
  })
})