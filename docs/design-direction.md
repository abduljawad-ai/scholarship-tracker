# Design direction

Access date for all sources: **2026-11-27**. The sites below were read as patterns to learn from; no layout, copy, or branding was copied.

## Reference sites

### 1. GOV.UK Design System — https://design-system.service.gov.uk/ (public-service reference)

Also read: [page template](https://design-system.service.gov.uk/styles/page-template/) and [type scale](https://design-system.service.gov.uk/styles/type-scale/).

Patterns that work:

- **Skip link before the header, landing in a width-limited `<main>`.** The template puts `Skip to main content` ahead of `<header>`, and gives `<main id="main-content">` a single container. Why: keyboard users can bypass navigation in one keystroke, and reading width stays comfortable on large screens. Applied: `BaseLayout` emits the skip link first and `main#main` follows; the skip link becomes visible on focus.
- **Functional colour roles rather than raw hex values in components.** The colour guidance assigns `text`, `secondary-text`, `link`, `focus`, and background as named purposes, and explicitly requires WCAG 2.2 AA contrast. Why: a change to the palette does not require touching every component. Applied: all component styling reads semantic custom properties from `global.css`; no component contains a hex value.
- **A tested, responsive type scale with consistent vertical rhythm.** The scale increases body/heading sizes on small screens and uses line heights that are multiples of 5px. Why: legibility on phones without sacrificing scanning on desktop. Applied: a token-based type scale with explicit line heights, 16px body text (never smaller), and a fluid `clamp()` only for the hero heading.

Rejected: the GOV.UK brand blue, crown/logotype, and its fixed narrow typography — the site is independent and not a government service, and the warm neutral + emerald direction suits an education guide better.

### 2. MDN Web Docs — https://developer.mozilla.org/en-US/ (learning platform)

Also read: [frontend deep dive](https://developer.mozilla.org/en-US/blog/mdn-front-end-deep-dive/), April 8 2026.

Patterns that work:

- **Task-oriented top-level navigation and descriptive link labels.** The nav groups content by what a reader is trying to do (`HTML`, `CSS`, `Learn`, `Tools`, `About`) and sub-menus use plain language such as `Learn CSS: Styling basics`. Why: a large body of reference material stays navigable without a search-first mindset. Applied: a deliberately short four-destination header (`Scholarship Tracker`, `About`, `Archive`, `My Applications`) with descriptive, non-marketing labels; the nav can grow without restructuring.
- **Two explicit skip links (main content and search).** Why: different keyboard tasks need different bypass targets. Applied: the single main-content skip link required here; a second skip target would be added only if a persistent search control is introduced.
- **Simplified, unified styles and minimal shipped CSS/JS.** The 2026 frontend write-up describes replacing entangled styles with a flat, token-driven structure and shipping only the CSS/JS a page uses. Why: predictable styling and fast first render. Applied: one token file, semantic component classes, and a single tiny inline pre-paint script for theme selection — no theme framework or client-side router.

Rejected: MDN's very dense mega-menu and multi-column reference layout. This site has a handful of destinations, so that density would add noise, not wayfinding.

### 3. Stripe Docs — https://docs.stripe.com/ (polished product)

Also read: [Get started](https://docs.stripe.com/get-started).

Patterns that work:

- **Outcome-first entry points.** The landing content starts with `Create an account`, then `Start building`, then `Common use cases`, instead of an alphabetical product dump. Why: first-time visitors can identify their next action immediately. Applied: the home leads with a short, action-oriented statement and puts browsing first, with saved applications one click away in the header.
- **Short sections with plain, self-contained link text.** Each group is a small set of links whose text makes sense out of context. Why: scanning and screen-reader link lists both work. Applied: footer and nav links are explicit (`Report an issue or correction`, `My Applications`) rather than `click here`.
- **Restrained colour and generous whitespace around text-heavy content.** Why: hierarchy comes from spacing and size, not decoration. Applied: warm neutral surfaces, a single deep-emerald accent reserved for links, focus, and primary actions, and a spacing scale based on 4px increments.

Rejected: Stripe's gradients, illustration style, and product-marketing tone — they would compete with source-verification information, which is the substance of this site.

## Typography

Self-hosted variable font via Fontsource, imported in `src/styles/global.css` (no external font requests):

- Headings and body: **Inter Variable**, fallbacks `system-ui`, `-apple-system`, `"Segoe UI"`, `Roboto`, `Helvetica`, `Arial`, `sans-serif`. Headings 700 with negative tracking; body 400; labels 600–700 with slight positive tracking. There is one face; the Civic Scholar direction deliberately drops the earlier serif.
- `font-display: swap` comes from Fontsource; preload is unnecessary because the CSS is bundled with the site.

Type scale (rem tokens; px shown at a 16px root). Line heights are unitless tokens so text stays proportional when users zoom:

| Token | Size | Line height | Use |
| --- | --- | --- | --- |
| `--type-xs` | 0.6875rem / 11px | 1.45 | badge and chip labels |
| `--type-sm` | 0.8125rem / 13px | 1.5 | provider, metadata, helper text |
| `--type-base` | 1rem / 16px | 1.625 | body prose |
| `--type-lg` | 1.0625rem / 17px | 1.45 | card title |
| `--type-xl` | 1.25rem / 20px | 1.4 | section title |
| `--type-2xl` | 1.5rem / 24px | 1.3 | h1 on a phone |
| `--type-3xl` | 1.875rem / 30px | 1.25 | h1 on a wide screen |
| `--type-4xl` | 2.25rem / 36px | 1.2 | reserved |
| `--type-5xl` | 2.75rem / 44px | 1.1 | reserved |

## Spacing and radii

Spacing tokens: `--space-1` 4px, `--space-2` 8px, `--space-3` 12px, `--space-4` 16px, `--space-5` 24px, `--space-6` 32px, `--space-7` 40px, `--space-8` 48px, `--space-9` 64px, `--space-10` 80px, `--space-11` 96px, `--space-12` 128px. All in rem (base 0.25rem); Tailwind v4's `--spacing` is wired to `--space-1`, so utilities inherit the same scale.

Radius tokens: `--radius-small` 8px (controls), `--radius-medium` 12px (cards, inputs), `--radius-large` 16px (panels), `--radius-pill` 999px (status pills, chips).

Elevation: `--shadow-card` `0 1px 3px rgb(15 23 42 / 0.06), 0 1px 2px rgb(15 23 42 / 0.04)` for raised cards; `--shadow-raised` `0 4px 16px rgb(15 23 42 / 0.12)` for sticky bars and sheets. No coloured or diffuse glows.

## Palette and measured contrast

Ratios were calculated from the sRGB hex values with the WCAG 2.x relative-luminance formula (linearised channels, `(L_lighter + 0.05) / (L_darker + 0.05)`). All text pairs below exceed WCAG AA (4.5:1 normal text; 3:1 large text and non-text focus indicators and control borders).

| Role | Token | Light hex | Dark hex |
| --- | --- | --- | --- |
| Page background | `--color-bg` | `#fbfaf7` | `#0f131c` |
| Raised surface | `--color-surface` | `#ffffff` | `#111827` |
| Muted surface | `--color-surface-alt` | `#f3f4f1` | `#162032` |
| Body text | `--color-text` | `#0f172a` | `#f1f5f9` |
| Muted text | `--color-text-muted` | `#475569` | `#94a3b8` |
| Accent (links, focus, marks) | `--color-accent` | `#064e3b` | `#4edea3` |
| Accent hover / active | `--color-accent-strong` | `#047857` | `#10b981` |
| Accent tint surface | `--color-accent-soft` | `#ecfdf5` | `#064e3b` |
| Text on accent button | `--color-accent-contrast` | `#ffffff` | `#042f1f` |
| Decorative border | `--color-border` | `#e5e7eb` | `#1e293b` |
| Control border | `--color-control-border` | `#7c8c9e` | `#64748b` |
| Focus indicator | `--color-focus-ring` | `#047857` | `#4edea3` |

Status tokens: `--color-verified-surface/text/border` `#ecfdf5`/`#065f46`/`#a7f3d0` light and `#064e3b`/`#a7f3d0`/`#10b981` dark; `--color-provisional-*` `#fffbeb`/`#92400e`/`#fde68a` light and `#451a03`/`#fbbf24`/`#92400e` dark; `--color-unverified-*` `#f1f5f9`/`#475569`/`#cbd5e1` light and `#1e293b`/`#cbd5e1`/`#334155` dark; `--color-urgent-surface/text` `#fef2f2`/`#991b1b` light and `#4c0519`/`#fda4af` dark; `--color-funding-surface/text` `#e0f2fe`/`#0369a1` light and `#0c4a6e`/`#7dd3fc` dark.

Measured ratios:

| Pair | Light | Dark |
| --- | --- | --- |
| Body text on page background | 17.10:1 (`#0f172a` / `#fbfaf7`) | 16.96:1 (`#f1f5f9` / `#0f131c`) |
| Body text on raised surface | 17.85:1 (`#0f172a` / `#ffffff`) | 16.19:1 (`#f1f5f9` / `#111827`) |
| Muted text on page background | 7.26:1 (`#475569` / `#fbfaf7`) | 7.25:1 (`#94a3b8` / `#0f131c`) |
| Muted text on raised surface | 7.58:1 (`#475569` / `#ffffff`) | 6.92:1 (`#94a3b8` / `#111827`) |
| Muted text on muted surface | 6.86:1 (`#475569` / `#f3f4f1`) | 6.36:1 (`#94a3b8` / `#162032`) |
| Accent link on raised surface | 9.72:1 (`#064e3b` / `#ffffff`) | 10.39:1 (`#4edea3` / `#111827`) |
| Accent link on accent tint | 7.29:1 (`#065f46` / `#ecfdf5`) | 7.58:1 (`#a7f3d0` / `#064e3b`) |
| Accent-button text on accent background | 9.72:1 (`#ffffff` / `#064e3b`) | 8.59:1 (`#042f1f` / `#4edea3`) |
| Accent hover text on raised surface | 5.48:1 (`#047857` / `#ffffff`) | — |
| Focus ring on page background | 5.30:1 (`#047857` / `#fbfaf7`) | 10.88:1 (`#4edea3` / `#0f131c`) |
| Control border on raised surface (non-text) | 3.44:1 (`#7c8c9e` / `#ffffff`) | 3.73:1 (`#64748b` / `#111827`) |
| Control border on muted surface (non-text) | 3.12:1 (`#7c8c9e` / `#f3f4f1`) | 3.43:1 (`#64748b` / `#162032`) |
| Provisional badge text on its surface | 6.84:1 (`#92400e` / `#fffbeb`) | 8.97:1 (`#fbbf24` / `#451a03`) |
| Unverified badge text on its surface | 6.92:1 (`#475569` / `#f1f5f9`) | 9.85:1 (`#cbd5e1` / `#1e293b`) |
| Urgent pill text on its surface | 7.60:1 (`#991b1b` / `#fef2f2`) | 8.27:1 (`#fda4af` / `#4c0519`) |
| Funding chip text on its surface | 5.17:1 (`#0369a1` / `#e0f2fe`) | 5.67:1 (`#7dd3fc` / `#0c4a6e`) |

The decorative `--color-border` is intentionally below 3:1: it separates cards that are also separated by spacing and shadow, and it never carries meaning. Every interactive boundary uses `--color-control-border` or the focus ring.

## Dark-mode mapping

- `:root` declares `color-scheme: light dark` and every token with CSS `light-dark(light, dark)`, so the browser resolves tokens from the system preference when no explicit theme is present — including when JavaScript is disabled.
- `[data-theme='light']` sets `color-scheme: light`; `[data-theme='dark']` sets `color-scheme: dark`. Because `light-dark()` resolves against `color-scheme`, one token declaration covers both modes and the table above is the complete mapping.
- An inline pre-paint script in `<head>` reads `localStorage.theme` and sets `data-theme` before first paint, preventing a flash of the wrong theme. Stored values are only `light` or `dark`; anything else falls back to `prefers-color-scheme`.
- A `change` listener on `prefers-color-scheme` follows live system changes **only while no explicit choice is stored**. The header toggle writes the choice to `localStorage` and updates `data-theme`; it also re-syncs the browser `theme-color` meta from the resolved root background (`--color-bg`), so no hex value is duplicated in markup.
