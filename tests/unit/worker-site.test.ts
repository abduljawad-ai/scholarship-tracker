import { describe, expect, test } from 'vitest'
import worker from '../../worker-site/src/index'

function call(url: string) {
  return worker.fetch(new Request(url))
}

describe('redirect worker', () => {
  test('301s the root to the canonical origin', () => {
    const response = call('https://scholarships-pk.jawadabdul786110.workers.dev/')
    expect(response.status).toBe(301)
    expect(response.headers.get('location')).toBe('https://scholarships.is-a.dev/')
  })

  test('keeps the path and query string', () => {
    const response = call('https://scholarships-pk.pages.dev/listing/chevening/?ref=old')
    expect(response.status).toBe(301)
    expect(response.headers.get('location')).toBe(
      'https://scholarships.is-a.dev/listing/chevening/?ref=old',
    )
  })

  test('every request is a permanent redirect, never a 200', () => {
    for (const path of ['/about/', '/archive/', '/does-not-exist/', '/sitemap-index.xml']) {
      const response = call(`https://scholarships-pk.pages.dev${path}`)
      expect(response.status).toBe(301)
      expect(response.headers.get('location')).toBe(`https://scholarships.is-a.dev${path}`)
    }
  })
})
