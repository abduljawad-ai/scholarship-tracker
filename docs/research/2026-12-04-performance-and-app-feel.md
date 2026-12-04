# Performance and app feel — what to adopt, what to skip

Date: 2026-12-04
Scope: the 526 KB home page (107 cards, 854 inline SVG icons, 66 KB JSON island, one 49 KB AVIF hero, 123 KB CSS) on Cloudflare Pages. Ten options are checked against primary sources for browser support, cost on mobile data, and fit with the project rules: reading without JavaScript, SEO intact, no SPA rewrite. All sources were accessed on 2026-12-04. No application code or other file was changed.

## Summary

| Question | Short answer | § |
| --- | --- | --- |
| Native View Transitions vs `<ClientRouter />` | Native is CSS-only polish; the router buys speed, not just animation. Adopt native now, not the router | 1, 3 |
| Speculation Rules on 107 links | Do not prerender the feed. Prefetch-only, conservative, 4–6 explicit links at most | 2 |
| Astro `<Image />` for the hero | Yes, at build time — but the source must leave `public/` for `src/assets/` | 4 |
| PWA | Installability does not require a service worker; offline does. Defer unless offline is a requirement | 5 |
| `_headers` + `immutable` | Safe for hashed `/_astro/*` only; keep HTML at `max-age=0` | 6 |
| `content-visibility: auto` on 86 cards | Safe and useful below the fold; it saves layout/paint, not bytes | 7 |
| Icon delivery | Inline `<symbol>` sprite + `<use>`: ~175 KB raw HTML removed, no extra request | 8 |
| GitHub `schedule` reliability | Officially can be delayed or dropped. Worker cron → `workflow_dispatch` is the fix | 9 |
| Skeletons | Not on first paint for server-rendered HTML. `@starting-style` is for entry, not loading | 10 |

## 1. Native cross-document View Transitions

`@view-transition { navigation: auto; }` is a CSS-only opt-in. Both documents must be same-origin and both must opt in; `traverse`, `push` and `replace` navigations qualify, while browser-UI navigations and reloads do not [1][2]. Chrome skips a transition that takes longer than four seconds and rejects with `TimeoutError` [1].

Support: Chrome and Edge 126, Firefox 162, Safari 18.2 [3]. Older browsers ignore the at-rule and navigate normally, so there is no fallback code to maintain.

It cannot replace the router for speed. Astro's own comparison says browser-native transitions "don't alter the core functionality of a multi-page application, nor do they affect any existing scripts or add additional JavaScript to your page load. They simply add animations" [4]. There is no prefetch, no avoidance of the full document load, and no island state to preserve. It removes the white flash; it does not make the next page arrive sooner. On a slow connection the four-second timeout will often skip the animation exactly when the wait is worst.

`prefers-reduced-motion` is not automatic — the author opts out. Chrome's documented pattern disables the pseudo-element animations [5]:

```css
@media (prefers-reduced-motion: reduce) {
  ::view-transition-group(*),
  ::view-transition-old(*),
  ::view-transition-new(*) { animation: none !important; }
}
```

`navigation: none` is also a valid descriptor value if the transition should not start at all [2]. SEO is unaffected: pages stay real documents with real `<a href>` links and zero added JavaScript.

**Recommendation:** adopt it — one at-rule plus the media query. Do not adopt `<ClientRouter />` just for transitions.

## 2. Speculation Rules API

Two actions: `prefetch` fetches the document and its subresources into memory without rendering; `prerender` opens a hidden tab and runs its JavaScript [6]. Rules are either a URL list or document rules with a CSS selector, with `eagerness` of `immediate`, `eager`, `moderate` or `conservative` [6].

Support: `<script type="speculationrules">` is Chrome 109, Safari 27.3 and Firefox preview-only; `prerender` is Chrome-only [7]. Chrome's limits are the real constraint: mobile `eager`/`moderate` allows 6 prefetches and 2 prerenders (FIFO), `conservative` allows 2/2, `immediate` allows 50/10 [6]. Chrome also suppresses speculation under Save-Data, energy saver or low battery, memory pressure, and when "Preload pages" is off [6]. So 107 links do not become 107 prerenders — but two prerenders of this page still pull roughly 1 MB before the reader commits.

Astro's `prefetch()` uses `<link rel="prefetch">` where supported and `fetch()` in Safari; it only emits speculation rules when the `clientPrerender` experiment is enabled [8]. Its slow-connection guard is `navigator.connection.saveData || /2g/`, so 3G is not treated as slow [35].

**Recommendation:** no site-wide rules. If used at all, `prefetch` only, `eagerness: "conservative"`, and a selector such as `a[data-speculate]` on 4–6 navigation links.

## 3. Astro 7 `<ClientRouter />`

It adds client-side routing, view transitions, `transition:persist`, `transition:name` and lifecycle events [4]. Prefetch strategies are `tap`, `hover` (default), `viewport` and `load`; `data-astro-prefetch` opts a link in, and `prefetchAll` opts every link in [8]. When `<ClientRouter />` is present Astro enables `prefetchAll: true` by default [8] — on this page that is 107 links. Hover does not exist on touch, so the default buys little on a phone unless you choose `tap` or `viewport`.

Script lifecycle is the main migration cost. Bundled module scripts execute once and do not re-run after a swap; setup belongs in `astro:page-load`, with `astro:before-swap` / `astro:after-swap` for earlier hooks and `data-astro-rerun` for inline scripts [4]. `transition:persist` keeps an element or island across navigations, but CSS animations restart and iframes reload even with persist [4]; `transition:persist-props` controls whether an island re-renders with new props [4].

No-JS fallback is inherent: every link is a real `<a href>`, so without JavaScript each navigation is a normal document load and all content still works. Only the transitions and prefetch are lost.

Gotchas: the `prefetchAll` default; scripts silently not re-running; the `<head>` swap rules; `data-astro-reload` for per-link opt-out; cross-origin links bypass the router; the router ships a JS bundle on every page; and running it alongside native cross-document transitions is pointless because it intercepts internal navigations.

**Recommendation:** do not adopt yet. If adopted later, use `prefetch: { prefetchAll: false, defaultStrategy: 'hover' }`, opt in only nav and card links, and move every inline setup into `astro:page-load`.

## 4. Astro `<Image />` / `astro:assets`

For prerendered pages, `<Image>` and `<Picture>` transform at build time [9]. `<Picture formats={['avif','webp']}>` emits one `<source>` per format plus an `<img>` fallback [9]. `layout="constrained|full-width|fixed"` generates `srcset` and `sizes` automatically, and `widths` + `sizes` can override them [10]. `<Image>` sets width/height, `loading="lazy"` and `decoding="async"` by default; `priority` sets `loading="eager" decoding="sync" fetchpriority="high"` for the LCP image [10].

It can replace the hand-written 2064×512 hero — but only if the source moves from `public/brand/` into `src/assets/`. Astro does not process images in `public/` and cannot even infer their dimensions [9][10]. AVIF is a supported input format [10]. Each width × format is a real transform, and the docs warn that many images and widths increase build time [9]; five widths in two formats is ten files per build.

**Recommendation:** `<Picture src={hero} formats={['avif','webp']} layout="full-width" widths={[480,768,1080,1440,2064]} sizes="100vw" priority alt="">`, then delete the 726 KB `hero-desktop.jpg` fallback from `public/`. Match `sizes` to the hero container rather than assuming full-bleed if it is constrained on desktop.

## 5. PWA

Current Chrome installability criteria: HTTPS, a manifest with `name` or `short_name`, 192 px and 512 px icons, `start_url`, a valid `display`, `prefer_related_applications` false or absent, plus engagement (one click, 30 s) [11]. A service worker with a fetch handler is **not** on that list, and MDN states a service worker is "not a requirement for a PWA to be installable" [12]. A service worker is required for offline, not for install.

Options: `@vite-pwa/astro` (Workbox; 2.0.5 declares Astro 5, 6 and 7 peer support [13]) or a hand-written service worker (~60 lines, no build step, but you own the update logic).

`@vite-pwa/astro` pitfalls: by default vite-plugin-pwa precaches `**/*.{js,css,html}` [14], which on 91 pages means 91 HTML documents in the first-visit precache — override `globPatterns` to exclude HTML and cache pages at runtime; `registerType: 'autoUpdate'` forces `skipWaiting` + `clientsClaim` and reloads open tabs, and the docs warn it can lose data in open forms [15], so prefer `prompt`; `cleanupOutdatedCaches` deletes old precache entries, so an old tab can request a chunk that is no longer precached (hashed `/_astro/*` files stay on the CDN, so online recovery works, offline it does not).

Daily-changing content needs a split strategy: `NetworkFirst` with a ~3 s timeout for HTML, falling back to cache then `/offline/`; `CacheFirst` for hashed `/_astro/*`; `StaleWhileRevalidate` for images and fonts [16]. Precache only the shell, `/offline/`, the manifest and icons. Register with `updateViaCache: 'none'` if the service worker script must never come from the HTTP cache [36].

**Recommendation:** defer until offline saved applications is a product requirement. If it becomes one, use `@vite-pwa/astro` with `registerType: 'prompt'` and the split above.

## 6. Cloudflare Pages `_headers`

Syntax: a path or pattern line, then indented `Name: value` lines; up to 100 rules; 2,000 characters per line; matching rules are additive; a header set twice is joined with a comma [17]. That last rule bites `Cache-Control`: a `/*` rule plus a `/_astro/*` rule produces conflicting `max-age` directives, and RFC 9111 says caches use the first occurrence or treat the response as stale [17][37].

Pages already sends `Cache-Control: public, max-age=0, must-revalidate` and an `ETag` for cacheable assets [18]. HTML therefore revalidates on every navigation and gets a cheap 304. Keep it that way: it is what makes a deploy visible immediately.

`immutable` is defined by RFC 8246 — a fresh response never needs revalidation, even on reload [19]. It is only safe when the URL changes with the content. Astro's `/_astro/*` filenames contain content hashes [9], so they qualify.

```text
/_astro/*
  Cache-Control: public, max-age=31536000, immutable
```

Do not add a `/*` Cache-Control rule, and do not put `immutable` on HTML, the manifest or `sw.js`. Place the file at `public/_headers` so it lands in the build output that Cloudflare reads [17]. `_headers` does not apply to Pages Functions, which is irrelevant for a static build [17].

## 7. `content-visibility: auto`

Support: Chrome 85, Firefox 125, Safari 18; Baseline newly available on 2025-09-15 [20][21][22]. Unsupported browsers render normally.

It skips layout and paint for off-screen subtrees. It does not reduce HTML bytes, DOM construction, or the 854 icon nodes [21]. `contain-intrinsic-size: auto <length>` supplies a placeholder height and then remembers the rendered size, which is what keeps the scrollbar stable [21]; the `auto` keyword needs Chrome 117, Firefox 117 or Safari 17 [22].

Accessibility is better than its reputation: with `auto`, skipped content stays in the accessibility tree, remains findable with Ctrl+F, focusable and selectable; `hidden` is the value that removes it [20]. The common "breaks find-in-page" objection applies to `hidden`, not `auto`.

Caveats on cards: `auto` applies size, style and paint containment, so a card becomes a containing block and a stacking context and absolutely positioned children cannot escape it; height is not content-derived until the card renders, so a wrong intrinsic size shows up as scrollbar length changes; anchor links into a skipped card and `position: sticky` descendants can behave oddly; and nothing above the fold benefits.

**Recommendation:** safe on the 86 cards as progressive enhancement, applied to the list children with `contain-intrinsic-size: auto 20rem`. Measure it — after cutting the icons and JSON this is a second-order win.

## 8. Icon delivery

| Option | HTML for 854 icons | Light-DOM nodes | Notes |
| --- | --- | --- | --- |
| Inline per instance (today) | ~230 KB | ~1,708 | current |
| `astro-icon` | ~230 KB minus SVGO | ~1,708 | inlines each icon per instance [25] |
| Inline `<symbol>` sprite + `<use>` | ~1.5 KB sprite + ~55 KB | ~1,708 | `currentColor`, no extra request |
| CSS mask + sprite | ~47 KB | ~854 | smallest DOM, one cacheable request |

`<use>` caveats: cloned nodes are not exposed to CSS, and properties are not guaranteed to inherit into the clone unless they are inherited properties [23]. `currentColor` works because `color` is inherited; put `fill="currentColor"` inside the symbol to be certain. An external `<use href="sprite.svg#id">` is subject to same-origin policy [23], so an inline sprite is the robust choice.

Mask caveats: `mask-image` is widely available [24], but older Chromium needs `-webkit-mask-image`; the element has no accessible name, so it needs `aria-hidden="true"` or `role="img"` + `aria-label`; a failed sprite leaves a solid block because the background paints unmasked; and forced-colors mode forces `background-color` to a system colour [34] (the shape survives, the chosen colour does not).

**Recommendation:** inline `<symbol>` sprite in the layout plus `<use>`, keeping the `Icon.astro` API. It removes ~175 KB of raw HTML, keeps `currentColor` and forced-colors behaviour, and adds no request. Mask is the next step if node count still hurts. Decorative icons keep `aria-hidden="true" focusable="false"`; a meaningful icon gets `role="img"` and a label.

## 9. GitHub Actions `schedule`

GitHub's official statement: `schedule` "can be delayed during periods of high loads of GitHub Actions workflow runs. High load times include the start of every hour. If the load is sufficiently high enough, some queued jobs may be dropped. To decrease the chance of delay, schedule your workflow to run at a different time of the hour" [26]. Scheduled workflows run only on the default branch, the shortest interval is 5 minutes, and they use UTC unless a timezone is set [26]. In a public repository they are disabled after 60 days without repository activity [26].

The external trigger: a Cloudflare Worker Cron Trigger calls `POST /repos/{owner}/{repo}/actions/workflows/{id}/dispatches` [27]. Cron Triggers run on UTC, are available on the free plan (5 per account), and changes take up to 15 minutes to propagate; invocations can be missed during propagation [29][30]. A daily dispatch is far inside the free 100,000 requests/day and 10 ms CPU per invocation [31].

Token: a fine-grained PAT with `Actions: write` on that repository, or a GitHub App installation token; classic PATs need `repo` [27]. Store it as a Worker secret.

Idempotency: the dispatch endpoint has no idempotency key and returns 200 with a run id [27]. Two defences: workflow-level `concurrency: { group: pipeline, cancel-in-progress: false }`, which allows one run at a time and by default replaces an older pending run [28]; and a preflight check that skips when a run is `queued`/`in_progress` or when `run-status.json.lastSuccessfulRun` is under ~20 hours old. Retry the Worker fetch on 5xx/timeout, but treat a timeout after a 200 as unknown and let the guards absorb the duplicate.

**Recommendation:** Worker cron at an off-peak minute (for example `17 3 * * *`), the GitHub `schedule` at a different off-peak minute as a backup, a concurrency group, and a logged run id.

## 10. Skeletons and `@starting-style`

On a static page the HTML already contains the cards. A skeleton shown before that HTML paints is a flash of fake content: it cannot make the real content arrive sooner and it delays the moment a reader sees a real scholarship. Do not skeleton the first render.

A skeleton is honest only for a client-side re-render that takes longer than ~100 ms (Doherty). Here that is the filter/sort of 107 cards from the 66 KB island. If measurement shows a stall, put the skeleton in the results region only, keep the controls interactive, and set `aria-busy="true"` with a text status.

The one-line shimmer:

```css
.skeleton {
  background: linear-gradient(90deg, var(--color-surface-alt) 25%, var(--color-border) 37%, var(--color-surface-alt) 63%);
  background-size: 400% 100%;
  animation: shimmer 1.4s ease infinite;
}
@keyframes shimmer { to { background-position: -200% 0; } }
@media (prefers-reduced-motion: reduce) { .skeleton { animation: none; } }
```

`@starting-style` is not a skeleton. It defines the starting values for an element's first style update, so a newly shown element can transition in [32]. Support: Chrome 117, Firefox 129, Safari 17.5; Baseline 2024 [33]. Use it for the filter results panel and the mobile menu, not for loading placeholders.

**Recommendation:** no skeleton on first paint; `@starting-style` fades for filter results and the mobile menu; a skeleton only if the filter measurably exceeds 100 ms.

## Decision table

| Problem | Best option | Why | Effort | Source |
| --- | --- | --- | --- | --- |
| 230 KB of repeated icons | Inline `<symbol>` sprite + `<use>` | ~175 KB raw HTML removed, `currentColor`, no request | 2–3 h | https://developer.mozilla.org/en-US/docs/Web/SVG/Reference/Element/use |
| Single-size 2064 px hero + 726 KB JPG fallback | `<Picture>` + `layout` + AVIF/WebP | Build-time `srcset`/`sizes`, mobile widths, no CLS | 1–2 h | https://docs.astro.build/en/guides/images/ |
| Assets revalidate on every view | `_headers` `immutable` for `/_astro/*` | Hashed URLs are safe to cache for a year | 30 min | https://developers.cloudflare.com/pages/configuration/headers/ |
| Below-fold rendering on cheap phones | `content-visibility: auto` + `contain-intrinsic-size` | Skips layout/paint, keeps a11y and find-in-page | 1 h | https://web.dev/articles/content-visibility |
| Page transitions | Native `@view-transition` + reduced-motion guard | Zero JS, zero SEO risk, no router | 30 min | https://developer.chrome.com/docs/web-platform/view-transitions/cross-document |
| Navigation latency | Prefetch 4–6 nav links | Hides an RTT without prerender bandwidth | 1 h | https://docs.astro.build/en/guides/prefetch/ |
| PWA / offline | Defer; then `@vite-pwa/astro` with `prompt` + runtime caching | Installability no longer needs a SW; offline does | 1–2 days | https://web.dev/articles/install-criteria |
| Scheduled pipeline drops | Worker cron → `workflow_dispatch` + concurrency | GitHub documents delays and dropped jobs | 3–4 h | https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows |
| Client-side filter stall | Skeleton in the results region only, `aria-busy` | SSR already paints; skeleton is for async work | 2 h | https://developer.mozilla.org/en-US/docs/Web/Accessibility/ARIA/Reference/Attributes/aria-busy |
| "SPA feel" | Do not adopt `<ClientRouter />` now | Still fetches the full page per nav; adds JS and lifecycle work | n/a | https://docs.astro.build/en/guides/view-transitions/ |

## Sources

1. https://developer.chrome.com/docs/web-platform/view-transitions/cross-document
2. https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/At-rules/@view-transition
3. https://github.com/mdn/browser-compat-data/blob/main/css/at-rules/view-transition.json
4. https://docs.astro.build/en/guides/view-transitions/
5. https://developer.chrome.com/docs/web-platform/view-transitions/same-document
6. https://developer.chrome.com/docs/web-platform/prerender-pages
7. https://github.com/mdn/browser-compat-data/blob/main/html/elements/script.json
8. https://docs.astro.build/en/guides/prefetch/
9. https://docs.astro.build/en/guides/images/
10. https://docs.astro.build/en/reference/modules/astro-assets/
11. https://web.dev/articles/install-criteria
12. https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_installable
13. https://www.npmjs.com/package/@vite-pwa/astro
14. https://vite-pwa-org.netlify.app/guide/service-worker-precache
15. https://vite-pwa-org.netlify.app/guide/auto-update
16. https://developer.chrome.com/docs/workbox/caching-strategies-overview
17. https://developers.cloudflare.com/pages/configuration/headers/
18. https://developers.cloudflare.com/pages/configuration/serving-pages/
19. https://www.rfc-editor.org/rfc/rfc8246.html
20. https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Properties/content-visibility
21. https://web.dev/articles/content-visibility
22. https://github.com/mdn/browser-compat-data/blob/main/css/properties/content-visibility.json
23. https://developer.mozilla.org/en-US/docs/Web/SVG/Reference/Element/use
24. https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Properties/mask
25. https://github.com/natemoo-re/astro-icon
26. https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows
27. https://docs.github.com/en/rest/actions/workflows#create-a-workflow-dispatch-event
28. https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/control-workflow-concurrency
29. https://developers.cloudflare.com/workers/configuration/cron-triggers/
30. https://developers.cloudflare.com/workers/platform/limits/
31. https://developers.cloudflare.com/workers/platform/pricing/
32. https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/At-rules/@starting-style
33. https://github.com/mdn/browser-compat-data/blob/main/css/at-rules/starting-style.json
34. https://developer.mozilla.org/en-US/docs/Web/CSS/@media/forced-colors
35. https://github.com/withastro/astro/blob/main/packages/astro/src/prefetch/index.ts
36. https://developer.mozilla.org/en-US/docs/Web/API/ServiceWorkerRegistration/updateViaCache
37. https://www.rfc-editor.org/rfc/rfc9111.html
