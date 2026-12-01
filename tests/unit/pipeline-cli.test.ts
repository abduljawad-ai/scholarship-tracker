import { expect, test } from 'vitest'
import { parseArgs } from '../../scripts/pipeline/main'

test('parseArgs reads the defaults for a local run', () => {
  expect(parseArgs([])).toEqual({
    maxItems: 20,
    sourceId: undefined,
    dryRun: false,
    live: false,
    discovery: true,
    forceSearch: false,
    forceResearch: false,
    seedScope: 'all',
    maxSeeds: 20,
    commit: true,
    push: false,
    concurrency: 2,
    runBudgetMs: 2_100_000,
  })
})

test('parses the heavy-run flags', () => {
  expect(
    parseArgs([
      '--live',
      '--seed-scope',
      'all',
      '--max-seeds',
      '20',
      '--concurrency',
      '4',
      '--no-commit',
    ]),
  ).toMatchObject({
    live: true,
    seedScope: 'all',
    maxSeeds: 20,
    concurrency: 4,
    commit: false,
    push: false,
  })
})

test('a dry run never commits even when commit was not disabled', () => {
  expect(parseArgs(['--dry-run']).commit).toBe(false)
  expect(parseArgs(['--dry-run', '--no-commit']).commit).toBe(false)
})

test('the wrapper flags survive a parse', () => {
  const options = parseArgs([
    '--max-items',
    '5',
    '--source',
    'chevening',
    '--force-search',
    '--force-research',
    '--no-discovery',
    '--push',
    '--run-budget-ms',
    '60000',
  ])

  expect(options).toMatchObject({
    maxItems: 5,
    sourceId: 'chevening',
    forceSearch: true,
    forceResearch: true,
    discovery: false,
    push: true,
    runBudgetMs: 60_000,
  })
})

test('reads CI defaults from the environment', () => {
  expect(
    parseArgs([], {
      PIPELINE_SEED_SCOPE: 'backlog',
      PIPELINE_MAX_SEEDS: '89',
      PIPELINE_CONCURRENCY: '4',
      PIPELINE_RUN_BUDGET_MS: '2100000',
      PIPELINE_PUSH: '1',
    }),
  ).toMatchObject({
    seedScope: 'backlog',
    maxSeeds: 89,
    concurrency: 4,
    runBudgetMs: 2_100_000,
    push: true,
  })
})

test('an explicit flag wins over the environment', () => {
  expect(
    parseArgs(['--seed-scope', 'known', '--max-seeds', '2', '--concurrency', '1'], {
      PIPELINE_SEED_SCOPE: 'all',
      PIPELINE_MAX_SEEDS: '89',
      PIPELINE_CONCURRENCY: '8',
    }),
  ).toMatchObject({ seedScope: 'known', maxSeeds: 2, concurrency: 1 })
})

test('rejects an unknown seed scope', () => {
  expect(() => parseArgs(['--seed-scope', 'everything'])).toThrow(/seed-scope/)
  expect(() => parseArgs([], { PIPELINE_SEED_SCOPE: 'everything' })).toThrow(/seed-scope/)
})

test('rejects non-positive numbers and unknown options', () => {
  expect(() => parseArgs(['--max-items', '0'])).toThrow(/positive integer/)
  expect(() => parseArgs(['--max-seeds', 'nope'])).toThrow(/positive integer/)
  expect(() => parseArgs(['--concurrency', '0'])).toThrow(/positive integer/)
  expect(() => parseArgs(['--run-budget-ms', '0'])).toThrow(/positive integer/)
  expect(() => parseArgs(['--unknown'])).toThrow()
})
