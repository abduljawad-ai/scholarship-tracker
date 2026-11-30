import { describe, expect, test } from 'vitest'
import {
  ProvenanceTracker,
  classifyHost,
  hostAllowed,
  linkAppearsInPage,
  normalizeUrlKey,
} from '../../scripts/pipeline/provenance'
import type { PageSnapshot } from '../../scripts/pipeline/types'

const SEED_URL = 'https://www.chevening.org/scholarship/pakistan/'
const APPLY_URL = 'https://apply.chevening.org/'

function page(overrides: Partial<PageSnapshot> = {}): PageSnapshot {
  return {
    url: SEED_URL,
    finalUrl: SEED_URL,
    status: 200,
    contentType: 'text/html',
    hash: 'hash',
    text: `Apply at ${APPLY_URL} before the deadline.`,
    html: `<html><body><a href="${APPLY_URL}">Apply</a></body></html>`,
    ...overrides,
  }
}

describe('classifyHost', () => {
  test('classifies gov, edu, registry, aggregator, and unknown hosts', () => {
    expect(classifyHost('https://www.hec.gov.pk/')).toBe('gov')
    expect(classifyHost('https://www.aku.edu/')).toBe('edu')
    expect(classifyHost('https://www.chevening.org/', ['chevening.org'])).toBe('official-provider')
    expect(classifyHost('https://www.scholars4dev.com/')).toBe('aggregator')
    expect(classifyHost('https://example.com/')).toBe('unknown')
  })

  test('an unknown or malformed URL is unknown', () => {
    expect(classifyHost('not a url')).toBe('unknown')
  })
})

describe('hostAllowed', () => {
  test('matches an exact host or a subdomain', () => {
    expect(hostAllowed('https://www.chevening.org/x', ['chevening.org'])).toBe(true)
    expect(hostAllowed('https://apply.chevening.org/', ['chevening.org'])).toBe(true)
    expect(hostAllowed('https://evil.example.net/', ['chevening.org'])).toBe(false)
  })
})

describe('normalizeUrlKey', () => {
  test('drops fragments and trailing slashes', () => {
    expect(normalizeUrlKey('https://Example.org/a/#x')).toBe('https://example.org/a')
  })
})

describe('linkAppearsInPage', () => {
  test('finds an href and a raw URL in the text', () => {
    const p = page()
    expect(linkAppearsInPage(APPLY_URL, p)).toBe(true)
    expect(linkAppearsInPage('https://other.example/x', p)).toBe(false)
  })

  test('a raw URL in the text counts even without an anchor', () => {
    const p = page({ html: '<html><body>no links</body></html>' })
    expect(linkAppearsInPage(APPLY_URL, p)).toBe(true)
  })
})

describe('ProvenanceTracker', () => {
  test('allows a linked apply portal but not an unlinked aggregator', () => {
    const tracker = new ProvenanceTracker(SEED_URL, ['chevening.org'])
    const seed = page()

    expect(tracker.record(APPLY_URL, SEED_URL, seed).allowed).toBe(true)
    expect(
      tracker.record('https://scholars4dev.com/x', SEED_URL, seed).allowed,
    ).toBe(false)
  })

  test('the seed is allowed and recorded with no parent', () => {
    const tracker = new ProvenanceTracker(SEED_URL, ['chevening.org'])
    const sources = tracker.sources()

    expect(sources).toHaveLength(1)
    expect(sources[0]).toMatchObject({
      url: SEED_URL,
      parentUrl: null,
      class: 'official-provider',
      allowed: true,
    })
  })

  test('a URL whose parent was not read is rejected', () => {
    const tracker = new ProvenanceTracker(SEED_URL, ['chevening.org'])
    const result = tracker.record(
      'https://other.example/x',
      'https://unread.example/',
      page(),
    )

    expect(result.allowed).toBe(false)
    expect(result.reason).toBe('parent page was not read')
  })

  test('a URL not linked from an allowed parent is rejected', () => {
    const tracker = new ProvenanceTracker(SEED_URL, ['chevening.org'])
    const result = tracker.record(
      'https://other.example/x',
      SEED_URL,
      page(),
    )

    expect(result.allowed).toBe(false)
    expect(result.reason).toBe('not linked from the parent page')
  })

  test('a second record of the same URL keeps the first answer', () => {
    const tracker = new ProvenanceTracker(SEED_URL, ['chevening.org'])
    tracker.record(APPLY_URL, SEED_URL, page())
    const again = tracker.record(APPLY_URL, SEED_URL, page())

    expect(again).toEqual({ allowed: true, reason: 'already recorded' })
    expect(tracker.sources()).toHaveLength(2)
  })

  test('allows() reports the seed and official hosts without recording', () => {
    const tracker = new ProvenanceTracker(SEED_URL, ['chevening.org'])

    expect(tracker.allows(SEED_URL)).toBe(true)
    expect(tracker.allows('https://apply.chevening.org/')).toBe(true)
    expect(tracker.allows('https://example.com/')).toBe(false)
    expect(tracker.sources()).toHaveLength(1)
  })

  test('sources() keeps first-read order with the parent chain', () => {
    const tracker = new ProvenanceTracker(SEED_URL, ['chevening.org'])
    tracker.record(APPLY_URL, SEED_URL, page())

    const sources = tracker.sources()
    expect(sources.map((entry) => entry.url)).toEqual([SEED_URL, APPLY_URL])
    expect(sources[1]!.parentUrl).toBe(SEED_URL)
  })
})