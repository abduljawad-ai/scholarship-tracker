import { mkdtempSync, readFileSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { expect, test } from 'vitest'
import { loadConfig } from '../../scripts/pipeline/config'
import { renderSummary, writeReport } from '../../scripts/pipeline/report'
import type { RunReport } from '../../scripts/pipeline/types'

function report(): RunReport {
  return {
    runId: '2026-11-27T06-00-00-000Z',
    startedAt: '2026-11-27T06:00:00.000Z',
    finishedAt: '2026-11-27T06:01:00.000Z',
    status: 'complete',
    published: ['chevening-pakistan'],
    unchanged: ['hec-need-based'],
    skipped: ['sindh-matric::https://www.sindh.gov.pk/'],
    failed: [{ item: 'fulbright::https://www.usefp.org/', error: 'HTTP 500' }],
    blocked: [],
    paused: [],
    unhealthy: ['daad'],
    review: [
      {
        sourceId: 'hec',
        url: 'https://www.hec.gov.pk/english/scholarshipsgrants/NBS/Pages/default.aspx',
        reason: 'Official page changed; review the cycle and guide by hand',
      },
    ],
    warnings: ['No independent verifier for chevening-pakistan.'],
    candidates: 2,
    leads: 1,
    promoted: 0,
    checked: 3,
    remaining: 0,
    sources: {
      chevening: { fetched: 1, published: 1, failed: 0 },
      fulbright: { fetched: 1, published: 0, failed: 1 },
    },
    providers: { groq: { calls: 4, errors: 0, cooldowns: 0 } },
    discovery: {
      rounds: [
        {
          round: 1,
          queries: ['Example Foundation scholarship'],
          fetched: 2,
          accepted: 1,
          gaps: [],
          stopReason: 'round-cap',
        },
      ],
      fetched: 2,
      accepted: 1,
      queries: ['Example Foundation scholarship'],
      stopReason: 'round-cap',
      errors: ['https://example.org/sitemap.xml: HTTP 404'],
    },
    sessions: [
      {
        seedId: 'chevening',
        programId: 'chevening-pakistan',
        status: 'published',
        verification: 'passed',
        turns: 5,
        calls: 6,
        retries: 1,
        fetches: 3,
        searches: 1,
        inputTokens: 1200,
        outputTokens: 300,
        packChars: 8000,
        packPages: 2,
        deadlineWindowFirst: true,
        quoteDrops: 1,
        keys: ['gemini:1', 'gemini:2'],
        verificationProvider: 'gemini',
        verificationIndependent: false,
        verifier: { provider: 'gemini', keyLabel: 'gemini:2', warning: null, independent: false },
        commit: { sha: 'abcdef1234567', error: null },
        error: null,
      },
      {
        seedId: 'fulbright',
        programId: null,
        status: 'skipped',
        verification: null,
        turns: 0,
        calls: 0,
        retries: 0,
        fetches: 0,
        searches: 0,
        inputTokens: 0,
        outputTokens: 0,
        packChars: null,
        packPages: null,
        deadlineWindowFirst: null,
        quoteDrops: 0,
        keys: [],
        verificationProvider: null,
        verificationIndependent: null,
        verifier: null,
        commit: null,
        error: 'fresh',
      },
    ],
  }
}

test('writeReport writes valid JSON atomically and leaves no temp file', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'pipeline-report-'))
  const config = loadConfig({}, root)
  const input = report()

  const file = writeReport(config, input)

  expect(file).toBe(path.join(config.reportsDir, `${input.runId}.json`))
  expect(readdirSync(config.reportsDir)).toEqual([`${input.runId}.json`])
  expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual(input)
})

test('renderSummary reports counts and lists the outcomes', () => {
  const markdown = renderSummary(report())

  expect(markdown).toContain('Scholarship pipeline — complete')
  expect(markdown).toContain('Checked: 3')
  expect(markdown).toContain('Remaining: 0')
  expect(markdown).toContain('Published: 1')
  expect(markdown).toContain('Unchanged: 1')
  expect(markdown).toContain('Failed: 1')
  expect(markdown).toContain('Review needed: 1')
  expect(markdown).toContain('Candidates: 2')
  expect(markdown).toContain('Leads: 1')
  expect(markdown).toContain('Promoted: 0')
  expect(markdown).toContain('- Provider calls: 6 (3.0 per session, max 6)')
  expect(markdown).toContain('- chevening-pakistan')
  expect(markdown).toContain('- fulbright::https://www.usefp.org/: HTTP 500')
  expect(markdown).toContain('### Warnings')
  expect(markdown).toContain('- No independent verifier for chevening-pakistan.')
  expect(markdown).toContain('### Unhealthy sources')
  expect(markdown).toContain('- daad')
  expect(markdown).toContain('Discovery: 2 fetched, 1 accepted (round-cap)')
  expect(markdown).toContain('### Discovery errors')
  expect(markdown).toContain('- https://example.org/sitemap.xml: HTTP 404')
  expect(markdown).toContain('### Sessions')
  expect(markdown).toContain('| chevening-pakistan | published | passed | 5 | 3 | 1 | 1500 | gemini:1, gemini:2 | gemini/gemini:2 | abcdef1 | - |')
  expect(markdown).toContain('| fulbright | skipped | - | 0 | 0 | 0 | 0 | - | - | - | fresh |')
})

test('the summary separates blocked sessions from failures', () => {
  const summary = renderSummary({ ...report(), failed: [], blocked: ['chevening'] })

  expect(summary).toContain('Failed: 0')
  expect(summary).toContain('Blocked (no page read): 1')
})
