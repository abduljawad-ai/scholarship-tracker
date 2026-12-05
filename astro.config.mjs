import { rmSync, writeFileSync } from 'node:fs'
import { defineConfig } from 'astro/config'
import sitemap from '@astrojs/sitemap'
import tailwindcss from '@tailwindcss/vite'

// Stable production URL. Workers static assets, not pages.dev: the pages.dev
// hostname is served from Cloudflare ranges that Pakistani networks blackhole
// (188.114.96.0/20 and 2a06:98c1::/32), while workers.dev uses the standard
// ranges that work there. Canonical links, the sitemap and robots.txt must
// share this origin.
const site = 'https://scholarships-pk.jawadabdul786110.workers.dev'

// The old pages.dev link was shared widely before the move. Visitors whose
// resolver reaches it should land on the Worker instead of a hostname some
// networks drop. Only the legacy Pages build (CF_PAGES=1) ships this file; the
// Worker build deletes it so the redirect can never point at itself.
const legacyPagesRedirect = {
  name: 'legacy-pages-redirect',
  hooks: {
    'astro:build:done': ({ dir }) => {
      const file = new URL('_redirects', dir)
      if (process.env.CF_PAGES === '1') {
        writeFileSync(file, `/* ${site}/:splat 302\n`)
      } else {
        rmSync(file, { force: true })
      }
    },
  },
}

export default defineConfig({
  site,
  // The stylesheets are render-blocking. Inline them so first paint and the
  // hero fetch do not wait for a second round trip on a high-latency link.
  build: {
    inlineStylesheets: 'always',
  },
  // Phones have no hover. Prefetch on touchstart/mousedown so the next
  // document is already in flight while the finger lifts.
  prefetch: {
    prefetchAll: true,
    defaultStrategy: 'tap',
  },
  integrations: [
    legacyPagesRedirect,
    sitemap({
      // A 404 page is not a destination and must not appear in the sitemap.
      // Unconfirmed leads are noindex pointers, so they stay out too.
      filter: (page) => !page.includes('/404') && !page.includes('/leads'),
    }),
  ],
  vite: {
    plugins: [tailwindcss()],
  },
})
