import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'

const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8')

const ORIGIN = 'https://scholarships-pk.jawadabdul786110.workers.dev'

test('the build, the Worker config, and robots.txt share one origin', () => {
  // A second origin here is how duplicate content starts: canonical links,
  // the sitemap, robots.txt, and the deployed host must all agree.
  expect(read('astro.config.mjs')).toContain(`const site = '${ORIGIN}'`)
  expect(read('public/robots.txt')).toContain(`Sitemap: ${ORIGIN}/sitemap-index.xml`)
  expect(read('wrangler.site.toml')).toContain('directory = "./dist"')
  expect(() => read('public/CNAME')).toThrow()
})
