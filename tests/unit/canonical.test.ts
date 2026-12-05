import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'

const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8')

const ORIGIN = 'https://scholarships.is-a.dev'

test('the build, the Pages CNAME, and robots.txt share one origin', () => {
  // A second origin here is how duplicate content starts: canonical links,
  // the sitemap, robots.txt, and the custom domain must all agree.
  expect(read('astro.config.mjs')).toContain(`const site = '${ORIGIN}'`)
  expect(read('public/CNAME').trim()).toBe(new URL(ORIGIN).hostname)
  expect(read('public/robots.txt')).toContain(`Sitemap: ${ORIGIN}/sitemap-index.xml`)
})
