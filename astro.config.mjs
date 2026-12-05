import { rmSync, writeFileSync } from 'node:fs'
import { defineConfig } from 'astro/config'
import sitemap from '@astrojs/sitemap'
import tailwindcss from '@tailwindcss/vite'

// Stable production URL. The site is published to GitHub Pages at this address:
// a free, neutral subdomain with no personal name in it. Canonical links, the
// sitemap and robots.txt must share this origin, and every older hostname 301s
// here so no page is ever served from two places.
const site = 'https://scholarships.is-a.dev'

// The old pages.dev link was shared widely before the move. Visitors whose
// resolver reaches it should land on the canonical origin instead of a hostname
// some networks drop. Only the legacy Pages build (CF_PAGES=1) ships this file;
// every other build deletes it, because the Worker that owns the old hostnames
// is a redirector and must never also publish a copy of the site.
const legacyPagesRedirect = {
  name: 'legacy-pages-redirect',
  hooks: {
    'astro:build:done': ({ dir }) => {
      const file = new URL('_redirects', dir)
      if (process.env.CF_PAGES === '1') {
        writeFileSync(file, `/* ${site}/:splat 301\n`)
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
