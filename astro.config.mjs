import { defineConfig } from 'astro/config'
import sitemap from '@astrojs/sitemap'

// Stable production URL. Cloudflare Pages builds and serves the site at this
// address on every push to `main`. Canonical links, the sitemap and robots.txt
// must share this origin. `workers.dev` stays deployable as a fallback host.
const site = 'https://scholarships-pk.pages.dev'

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
    sitemap({
      // A 404 page is not a destination and must not appear in the sitemap.
      // Unconfirmed leads are noindex pointers, so they stay out too.
      filter: (page) => !page.includes('/404') && !page.includes('/leads'),
    }),
  ],
})
