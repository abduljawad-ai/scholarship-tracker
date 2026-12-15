// Renders the brand assets that ship in `public/brand` from the one master
// mark (`public/brand/mark.svg`). Run `node scripts/brand-render.mjs` after the
// mark changes, then commit the PNGs.
//
// Playwright does the rasterising, so no image library is added to the build.
import { readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const out = join(root, 'public/brand')

const PAPER = '#f4f1ea'
const INK = '#0e2a22'
const INK_60 = 'rgba(14, 42, 34, 0.72)'
const HAIR = 'rgba(14, 42, 34, 0.18)'
const GREEN = '#0d7a43'
const STAMP = '#b53d17'

const [mark, lato700, lato400, mono500] = await Promise.all([
  readFile(join(out, 'mark.svg'), 'utf8'),
  readFile(join(root, 'node_modules/@fontsource/lato/files/lato-latin-700-normal.woff2')),
  readFile(join(root, 'node_modules/@fontsource/lato/files/lato-latin-400-normal.woff2')),
  readFile(
    join(
      root,
      'node_modules/@fontsource/red-hat-mono/files/red-hat-mono-latin-500-normal.woff2',
    ),
  ),
])

const markData = `data:image/svg+xml;base64,${Buffer.from(mark).toString('base64')}`
const font = (bytes) => `data:font/woff2;base64,${bytes.toString('base64')}`

const fontFace = `
  @font-face { font-family: Lato; font-weight: 400; src: url(${font(lato400)}) format('woff2'); }
  @font-face { font-family: Lato; font-weight: 700; src: url(${font(lato700)}) format('woff2'); }
  @font-face { font-family: 'Red Hat Mono'; font-weight: 500; src: url(${font(mono500)}) format('woff2'); }
`

const base = `
  *, *::before, *::after { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; }
  body { background: ${PAPER}; color: ${INK}; -webkit-font-smoothing: antialiased; }
`

/** A square app tile: paper and the mark, nothing else. */
function tile(size, markWidthRatio) {
  return `<!doctype html><html><head><meta charset="utf-8"><style>${fontFace}${base}
    .tile {
      width: ${size}px; height: ${size}px;
      display: grid; place-items: center;
      background: ${PAPER};
    }
    img { width: ${Math.round(size * markWidthRatio)}px; height: auto; }
  </style></head><body><div class="tile"><img src="${markData}" alt=""></div></body></html>`
}

/** The 1200x630 share card: a printed record, not a marketing banner. */
const og = `<!doctype html><html><head><meta charset="utf-8"><style>${fontFace}${base}
  body {
    width: 1200px; height: 630px; position: relative; overflow: hidden;
    background:
      radial-gradient(circle at 1px 1px, rgba(14, 42, 34, 0.11) 1px, transparent 0) 0 0 / 20px 20px,
      ${PAPER};
    font-family: Lato, sans-serif;
  }
  .frame { position: absolute; inset: 40px; border: 1px solid ${HAIR}; }
  .crop { position: absolute; width: 18px; height: 18px; }
  .crop::before, .crop::after { content: ''; position: absolute; background: rgba(14, 42, 34, 0.42); }
  .crop::before { width: 18px; height: 1px; }
  .crop::after { width: 1px; height: 18px; }
  .tl { top: 20px; left: 20px; } .tl::before, .tl::after { top: 0; left: 0; }
  .tr { top: 20px; right: 20px; } .tr::before { top: 0; right: 0; } .tr::after { top: 0; right: 0; }
  .bl { bottom: 20px; left: 20px; } .bl::before { bottom: 0; left: 0; } .bl::after { bottom: 0; left: 0; }
  .br { bottom: 20px; right: 20px; } .br::before { bottom: 0; right: 0; } .br::after { bottom: 0; right: 0; }

  .copy { position: absolute; left: 96px; top: 96px; width: 660px; }
  .eyebrow {
    font-family: 'Red Hat Mono', monospace; font-size: 15px; letter-spacing: 0.18em;
    text-transform: uppercase; color: ${INK_60}; margin: 0 0 26px;
  }
  h1 { font-size: 64px; line-height: 1.08; letter-spacing: -0.035em; font-weight: 700; margin: 0; }
  h1 em { font-style: normal; color: ${GREEN}; }
  p.sub { font-size: 25px; line-height: 1.42; color: ${INK_60}; margin: 26px 0 0; max-width: 600px; }

  .mark { position: absolute; right: 96px; top: 156px; width: 268px; }
  .markbar { position: absolute; right: 96px; top: 466px; width: 268px; padding-top: 14px;
    font-family: 'Red Hat Mono', monospace; font-size: 13px; letter-spacing: 0.18em; text-transform: uppercase; color: ${INK_60}; text-align: center; }

  .foot { position: absolute; left: 96px; right: 96px; bottom: 86px; border-top: 1px solid ${HAIR};
    padding-top: 16px; display: flex; justify-content: space-between; align-items: baseline;
    font-family: 'Red Hat Mono', monospace; font-size: 15px; letter-spacing: 0.1em; text-transform: uppercase; color: ${INK_60}; }
  .foot b { color: ${STAMP}; font-weight: 500; }
</style></head><body>
  <div class="frame"></div>
  <span class="crop tl"></span><span class="crop tr"></span>
  <span class="crop bl"></span><span class="crop br"></span>

  <div class="copy">
    <p class="eyebrow">For Pakistani students</p>
    <h1>Find a scholarship you can <em>actually</em> apply for.</h1>
    <p class="sub">A short, checked list. Every listing links to the official page it was built from.</p>
  </div>

  <img class="mark" src="${markData}" alt="">
  <div class="markbar">Scholarship Tracker</div>

  <div class="foot">
    <span>scholarships-pk.pages.dev</span>
    <span><b>No account</b> · No tracking</span>
  </div>
</body></html>`

const browser = await chromium.launch()
const page = await browser.newPage({ deviceScaleFactor: 1 })

async function shoot(html, width, height, file) {
  await page.setViewportSize({ width, height })
  await page.setContent(html, { waitUntil: 'load' })
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({
    path: join(out, file),
    clip: { x: 0, y: 0, width, height },
  })
  console.log('write', join('public/brand', file))
}

await shoot(tile(512, 0.66), 512, 512, 'icon-512.png')
await shoot(tile(192, 0.66), 192, 192, 'icon-192.png')
await shoot(tile(512, 0.44), 512, 512, 'icon-maskable-512.png')
await shoot(tile(180, 0.66), 180, 180, 'apple-touch-icon.png')
await shoot(tile(64, 0.72), 64, 64, 'favicon-64.png')
await shoot(og, 1200, 630, 'og-default.png')

await browser.close()

// The vector favicon is the tile without raster text: a paper square and the
// mark. It is written from the same master mark.
const inner = mark
  .replace(/^[\s\S]*?<svg[^>]*>/, '')
  .replace(/<\/svg>\s*$/, '')
await writeFile(
  join(out, 'favicon.svg'),
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
  <rect width="64" height="64" fill="${PAPER}"/>
  <svg x="6" y="17" width="52" height="42" viewBox="63 100 386 312">${inner}</svg>
</svg>
`,
)
console.log('write public/brand/favicon.svg')
