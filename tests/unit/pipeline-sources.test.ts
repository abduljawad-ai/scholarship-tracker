import { mkdtempSync, writeFileSync, readFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { expect, test } from 'vitest'
import {
  loadSources,
  loadSourcesWithDiscovered,
  writeDiscoveredSource,
} from '../../scripts/pipeline/sources'
import type { SourceConfig } from '../../scripts/pipeline/types'

function registryFile(content: unknown): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'sources-'))
  const file = path.join(dir, 'sources.json')
  writeFileSync(file, JSON.stringify(content))
  return file
}

const VALID_SOURCE = {
  sourceId: 'chevening',
  programId: 'chevening-pakistan',
  provider: 'UK Foreign, Commonwealth and Development Office',
  officialHosts: ['chevening.org'],
  pageUrls: ['https://www.chevening.org/scholarships/'],
  indexUrls: ['https://www.chevening.org/scholarships/'],
  discovery: true,
  archived: false,
}

test('loads a valid registry', () => {
  const sources = loadSources(registryFile([VALID_SOURCE]))
  expect(sources).toHaveLength(1)
  expect(sources[0].sourceId).toBe('chevening')
})

test('defaults mode to extract and accepts monitor', () => {
  const monitor = { ...VALID_SOURCE, sourceId: 'monitor', mode: 'monitor' }
  const sources = loadSources(registryFile([VALID_SOURCE, monitor]))

  expect(sources[0]!.mode).toBe('extract')
  expect(sources[1]!.mode).toBe('monitor')
})

test('rejects an unknown mode', () => {
  const file = registryFile([{ ...VALID_SOURCE, mode: 'publish' }])
  expect(() => loadSources(file)).toThrow()
})

test('rejects a duplicate sourceId', () => {
  const file = registryFile([VALID_SOURCE, VALID_SOURCE])
  expect(() => loadSources(file)).toThrow(/duplicate/i)
})

test('rejects a non-HTTPS page URL', () => {
  const file = registryFile([
    { ...VALID_SOURCE, pageUrls: ['http://www.chevening.org/scholarships/'] },
  ])
  expect(() => loadSources(file)).toThrow(/https/i)
})

test('rejects an empty officialHosts list', () => {
  const file = registryFile([{ ...VALID_SOURCE, officialHosts: [] }])
  expect(() => loadSources(file)).toThrow()
})

test('rejects an unknown field', () => {
  const file = registryFile([{ ...VALID_SOURCE, extra: true }])
  expect(() => loadSources(file)).toThrow()
})

test('rejects a missing file with a readable error', () => {
  expect(() => loadSources('/nonexistent/pipeline/sources.json')).toThrow(/sources/i)
})

// --- discovered overlay (P4: re-check promoted programs) ---

function tempDir(): string {
  return mkdtempSync(path.join(tmpdir(), 'discovered-'))
}

const AUTO_SOURCE: SourceConfig = {
  sourceId: 'auto-zebra-scholarship',
  programId: 'zebra-scholarship',
  provider: 'Example Foundation',
  officialHosts: ['example.org'],
  pageUrls: ['https://example.org/scholarship/'],
  indexUrls: [],
  discovery: false,
  archived: false,
  mode: 'extract',
}

test('loadSourcesWithDiscovered returns curated only when overlay is absent', () => {
  const dir = tempDir()
  const registry = path.join(dir, 'sources.json')
  writeFileSync(registry, JSON.stringify([VALID_SOURCE]))
  const discovered = path.join(dir, 'discovered-sources.json')

  const sources = loadSourcesWithDiscovered(registry, discovered)
  expect(sources).toHaveLength(1)
  expect(sources[0]!.sourceId).toBe('chevening')
})

test('discovered overlay adds programs the curated registry does not have', () => {
  const dir = tempDir()
  const registry = path.join(dir, 'sources.json')
  const discovered = path.join(dir, 'discovered-sources.json')
  writeFileSync(registry, JSON.stringify([VALID_SOURCE]))
  writeDiscoveredSource(discovered, AUTO_SOURCE)

  const sources = loadSourcesWithDiscovered(registry, discovered)
  expect(sources.map((s) => s.sourceId).sort()).toEqual(['auto-zebra-scholarship', 'chevening'])
})

test('curated registry wins on a duplicate sourceId', () => {
  const dir = tempDir()
  const registry = path.join(dir, 'sources.json')
  const discovered = path.join(dir, 'discovered-sources.json')
  // Curated chevening points at /scholarships/; overlay tries to override it.
  writeFileSync(registry, JSON.stringify([VALID_SOURCE]))
  writeDiscoveredSource(discovered, { ...AUTO_SOURCE, sourceId: 'chevening' })

  const sources = loadSourcesWithDiscovered(registry, discovered)
  const chevening = sources.find((s) => s.sourceId === 'chevening')!
  expect(sources).toHaveLength(1)
  expect(chevening.pageUrls[0]).toContain('/scholarships/')
})

test('writeDiscoveredSource replaces an existing entry with the same id', () => {
  const dir = tempDir()
  const discovered = path.join(dir, 'discovered-sources.json')
  writeDiscoveredSource(discovered, AUTO_SOURCE)
  writeDiscoveredSource(discovered, { ...AUTO_SOURCE, provider: 'Updated Foundation' })

  const stored = JSON.parse(readFileSync(discovered, 'utf8'))
  expect(stored).toHaveLength(1)
  expect(stored[0].provider).toBe('Updated Foundation')
})

test('writeDiscoveredSource refuses an invalid source', () => {
  const dir = tempDir()
  const discovered = path.join(dir, 'discovered-sources.json')
  expect(() =>
    writeDiscoveredSource(discovered, { ...AUTO_SOURCE, pageUrls: ['http://insecure.example/'] }),
  ).toThrow()
  expect(existsSync(discovered)).toBe(false)
})
