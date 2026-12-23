// TaiwanICDF Scholarship Program (icdf.org.tw). The captured page is a
// navigation shell: the programme's eligibility, procedure and regulations
// live behind JavaScript-driven tabs that the fetched text does not include.
// The scraper claims the source and publishes nothing new, so the existing
// programme record is kept and the model path is skipped.
import type { Observation } from "../agent/types"
import { makeDraft, type ScrapeContext, type ScrapeResult, type Scraper } from "./types"
import { hostOf } from "./text"

const HOST = "icdf.org.tw"

function buildTaiwan(page: Observation, ctx: ScrapeContext): ScrapeResult | null {
  if (!/TaiwanICDF Scholarship Program/.test(page.text)) return null

  const title =
    ctx.existing?.title?.trim() ||
    ctx.seed.title.trim() ||
    "TaiwanICDF International Higher Education Scholarship Program"
  const provider =
    ctx.existing?.provider?.trim() ||
    ctx.seed.provider.trim() ||
    "International Cooperation and Development Fund (TaiwanICDF)"

  const draft = makeDraft({
    title,
    provider,
    providerType: ctx.existing?.providerType ?? "gov",
    country: ctx.existing?.country ?? "Taiwan",
    cycles: [
      {
        label: null,
        status: null,
        dates: { opens: null, deadline: null, resultsDate: null, studyStart: null },
        apply: { url: null, portalName: null, fee: null },
      },
    ],
  })
  return { draft, support: [] }
}

export const taiwanScraper: Scraper = {
  id: "taiwan",
  hosts: [HOST],
  sourceIds: ["taiwan-icdf-higher-education-scholarship"],
  async scrape(ctx) {
    const page = ctx.pages.find((candidate) =>
      /(?:^|\.)icdf\.org\.tw$/i.test(hostOf(candidate.finalUrl || candidate.url)),
    )
    if (!page) return null
    return buildTaiwan(page, ctx)
  },
}
