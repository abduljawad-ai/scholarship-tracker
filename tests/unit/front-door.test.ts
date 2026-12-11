import { describe, expect, test } from 'vitest'
import worker from '../../front-door/src/index'

function call(url: string) {
  return worker.fetch(new Request(url))
}

describe('front-door worker', () => {
  test('301s the root to the running site', () => {
    const response = call('https://scholarships.jawadabdul786110.workers.dev/')
    expect(response.status).toBe(301)
    expect(response.headers.get('location')).toBe(
      'https://scholarships-pk.jawadabdul786110.workers.dev/',
    )
  })

  test('keeps the path and query string', () => {
    const response = call(
      'https://scholarships.jawadabdul786110.workers.dev/listing/chevening/?ref=old',
    )
    expect(response.status).toBe(301)
    expect(response.headers.get('location')).toBe(
      'https://scholarships-pk.jawadabdul786110.workers.dev/listing/chevening/?ref=old',
    )
  })

  test('every request is a permanent redirect, never a 200', () => {
    for (const path of ['/about/', '/archive/', '/does-not-exist/', '/sitemap-index.xml']) {
      const response = call(`https://scholarships.jawadabdul786110.workers.dev${path}`)
      expect(response.status).toBe(301)
      expect(response.headers.get('location')).toBe(
        `https://scholarships-pk.jawadabdul786110.workers.dev${path}`,
      )
    }
  })
})
