// University of Sydney scholarships landing page (sydney.edu.au/scholarships).
// The page is a generic directory shell pointing at a filtered search; it
// states no single scholarship's dates, funding or eligibility. The scraper
// claims the source and publishes nothing new so the existing record is kept
// and the model path is skipped.
import type { Observation } from "../agent/types"
import { makeDraft, type ScrapeContext, type ScrapeResult, type Scraper } from "./types"
import { hostOf } from "./text"

const HOST = "sydney.edu.au"

function buildSydney(page: Observation, ctx: ScrapeContext): ScrapeResult | null {
  if (!/We have hundreds of scholarships available each year/.test(page.text)) return null

  const title =
    ctx.existing?.title?.trim() ||
    ctx.seed.title.trim() ||
    "University of Sydney International Scholarships"
  const provider = ctx.existing?.provider?.trim() || ctx.seed.provider.trim() || "University of Sydney"

  const draft = makeDraft({
    title,
    provider,
    providerType: ctx.existing?.providerType ?? "university",
    country: ctx.existing?.country ?? "Australia",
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

export const sydneyScraper: Scraper = {
  id: "sydney",
  hosts: [HOST],
  sourceIds: ["usyd-international-scholarships"],
  async scrape(ctx) {
    const page = ctx.pages.find((candidate) =>
      /(?:^|\.)sydney\.edu\.au$/i.test(hostOf(candidate.finalUrl || candidate.url)),
    )
    if (!page) return null
    return buildSydney(page, ctx)
  },
}
