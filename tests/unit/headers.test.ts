import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'

const headers = readFileSync(new URL('../../public/_headers', import.meta.url), 'utf8')

test('hashed Astro assets are cached immutably', () => {
  expect(headers).toMatch(/^\/_astro\/\*$/m)
  expect(headers).toContain('Cache-Control: public, max-age=31536000, immutable')
})

test('no broad rule caches HTML', () => {
  // A "/*" path rule would apply to every HTML document.
  expect(headers).not.toMatch(/^\*?\/\*$/m)
  expect(headers).not.toMatch(/^\s*\/\*\s*$/m)
})

test('the runbook documents both cron slots', () => {
  const runbook = readFileSync(new URL('../../docs/runbook.md', import.meta.url), 'utf8')
  expect(runbook).toContain('17 22 * * *')
  expect(runbook).toContain('30 18 * * *')
  expect(runbook).toContain('[CF-Pages-Skip]')
})
