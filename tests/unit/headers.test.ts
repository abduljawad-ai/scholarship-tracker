import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'

const headers = readFileSync(new URL('../../public/_headers', import.meta.url), 'utf8')

test('hashed Astro assets are cached immutably', () => {
  expect(headers).toMatch(/^\/_astro\/\*$/m)
  expect(headers).toContain('Cache-Control: public, max-age=31536000, immutable')
})

test('no broad rule caches HTML', () => {
  // A "/*" rule is fine for security headers, but it must never set
  // Cache-Control: that would apply to every HTML document.
  for (const block of headers.split(/\n\s*\n/)) {
    const lines = block
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line.length > 0 && !line.startsWith('#'))
    if (lines[0] === '/*') {
      expect(lines.slice(1).join('\n')).not.toMatch(/Cache-Control/i)
    }
  }
})

test('the runbook documents both cron slots', () => {
  const runbook = readFileSync(new URL('../../docs/runbook.md', import.meta.url), 'utf8')
  expect(runbook).toContain('17 22 * * *')
  expect(runbook).toContain('0 2 * * *')
  expect(runbook).toMatch(/Pages skips the build.*`\[CF-Pages-Skip\]`/s)
})
