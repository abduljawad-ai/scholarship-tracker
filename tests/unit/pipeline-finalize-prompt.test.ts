import { expect, test } from 'vitest'
import { buildFinalizeRequest } from '../../scripts/pipeline/agent/prompt'
import type { ResearchSeed } from '../../scripts/pipeline/agent/types'

const SEED: ResearchSeed = {
  seedId: 'example',
  programId: 'example',
  title: 'Example Scholarship',
  provider: 'Example University',
  country: 'Pakistan',
  officialUrl: 'https://example.edu/scholarships/',
  officialHosts: ['example.edu'],
}

const INPUT = {
  seed: SEED,
  existingTitle: null,
  notes: 'Applications close on 3 November 2027.',
  evidence: '--- https://example.edu/scholarships/ ---\nApplications close on 3 November 2027.',
  shortlist: '--- https://example.edu/scholarships/ ---\n[1] Applications close on 3 November 2027.',
  budget: { turns: 3, fetches: 4, searches: 0 },
  spent: { turns: 0, fetches: 4, searches: 0 },
  promptsDir: new URL('../../pipeline/prompts', import.meta.url).pathname,
}

test('the finalize prompt carries the shortlist and its rules', () => {
  const request = buildFinalizeRequest(INPUT)

  expect(request.user).toContain('[1] Applications close on 3 November 2027.')
  expect(request.user).toContain('does it close the application')
  expect(request.user).toContain('"Not listed" is the correct answer')
})

test('a session with no candidate sentence says so instead of leaving a blank', () => {
  const request = buildFinalizeRequest({ ...INPUT, shortlist: '' })

  expect(request.user).toContain('(no candidate date sentence on the pages read)')
})

test('the shortlist never replaces the evidence pack', () => {
  const request = buildFinalizeRequest(INPUT)

  expect(request.user).toContain('Page excerpts (quote only from these):')
  expect(request.user).toContain(INPUT.evidence)
})
