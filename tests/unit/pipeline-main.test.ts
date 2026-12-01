import { expect, test } from 'vitest'
import { parseArgs } from '../../scripts/pipeline/main'

test('parseArgs reads defaults and flags and rejects unknown options', () => {
  expect(parseArgs([])).toEqual({
    maxItems: 20,
    sourceId: undefined,
    dryRun: false,
    live: false,
    discovery: true,
    forceSearch: false,
  })
  expect(parseArgs(['--max-items', '5', '--source', 'chevening', '--dry-run', '--live'])).toEqual({
    maxItems: 5,
    sourceId: 'chevening',
    dryRun: true,
    live: true,
    discovery: true,
    forceSearch: false,
  })
  expect(parseArgs(['--no-discovery']).discovery).toBe(false)
  expect(parseArgs(['--force-search']).forceSearch).toBe(true)
  expect(() => parseArgs(['--unknown'])).toThrow()
  expect(() => parseArgs(['--max-items', '0'])).toThrow(/positive integer/)
})
