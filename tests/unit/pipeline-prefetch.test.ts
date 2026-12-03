import { expect, test, vi } from 'vitest'
import { fetchCandidates, officialCandidates } from '../../scripts/pipeline/prefetch'
import type { Observation, ResearchSeed } from '../../scripts/pipeline/agent/types'

const SEED: ResearchSeed = {
  seedId: 's',
  programId: null,
  title: 'Title',
  provider: 'Provider',
  country: 'Pakistan',
  officialUrl: 'https://www.example.edu/scholarship',
  officialHosts: ['example.edu'],
  pageUrls: [
    'https://www.example.edu/scholarship',
    'https://www.example.edu/scholarship/apply',
    'https://other.example.net/not-official',
  ],
  indexUrls: ['https://www.example.edu/scholarships'],
}

function page(url: string, finalUrl = url): Observation {
  return { url, finalUrl, status: 200, title: null, text: 'text', truncated: false, hash: 'h' }
}

test('keeps official candidates in trust order and drops the rest', () => {
  expect(officialCandidates(SEED)).toEqual([
    'https://www.example.edu/scholarship',
    'https://www.example.edu/scholarship/apply',
    'https://www.example.edu/scholarships',
  ])
})

test('dedupes a page listed twice and caps the list', () => {
  const seed: ResearchSeed = {
    ...SEED,
    pageUrls: ['https://www.example.edu/scholarship/', 'https://www.example.edu/one'],
    indexUrls: ['https://www.example.edu/two', 'https://www.example.edu/three'],
  }
  expect(officialCandidates(seed, [], 3)).toEqual([
    'https://www.example.edu/scholarship',
    'https://www.example.edu/one',
    'https://www.example.edu/two',
  ])
})

test('adds caller-supplied hits only when they are official', () => {
  const extras = ['https://www.example.edu/award', 'https://aggregator.test/award']
  expect(officialCandidates(SEED, extras)).toContain('https://www.example.edu/award')
  expect(officialCandidates(SEED, extras)).not.toContain('https://aggregator.test/award')
})

test('fetches at most the cap and warns on a failed candidate', async () => {
  const urls = [
    'https://www.example.edu/a',
    'https://www.example.edu/b',
    'https://www.example.edu/c',
  ]
  const fetchPage = vi.fn(async (url: string) => {
    if (url.endsWith('/b')) throw new Error('HTTP 500')
    return page(url)
  })

  const result = await fetchCandidates(urls, fetchPage, SEED.officialUrl, 2)

  expect(result.pages.map((entry) => entry.url)).toEqual([
    'https://www.example.edu/a',
    'https://www.example.edu/c',
  ])
  expect(result.warnings.join(' ')).toContain('HTTP 500')
  expect(fetchPage).toHaveBeenCalledTimes(3)
})

test('skips a redirect that lands on a page already read', async () => {
  const urls = ['https://www.example.edu/a', 'https://www.example.edu/a-alias']
  const fetchPage = async (url: string) => page(url, 'https://www.example.edu/a')

  const result = await fetchCandidates(urls, fetchPage, SEED.officialUrl, 4)

  expect(result.pages).toHaveLength(1)
})
