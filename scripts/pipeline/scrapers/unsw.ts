// UNSW scholarships landing page (scholarships.unsw.edu.au). The page is a
// generic searchable directory with featured links; the featured international
// item carries a typo'd range (1 December 2026 to 26 February 2026), so no date
// is published from it. The scraper claims the source and publishes nothing
// new so the existing record is kept and the model path is skipped.
import type { Observation } from "../agent/types"
import { makeDraft, type ScrapeContext, type ScrapeResult, type Scraper } from "./types"
import { hostOf } from "./text"

const HOST = "unsw.edu.au"

function buildUnsw(page: Observation, ctx: ScrapeContext): ScrapeResult | null {
  if (!/Realise your dream of studying and make the most of student life with our scholarships/.test(page.text)) {
    return null
  }

  const title =
    ctx.existing?.title?.trim() || ctx.seed.title.trim() || "UNSW International Scholarships"
  const provider =
    ctx.existing?.provider?.trim() || ctx.seed.provider.trim() || "University of New South Wales"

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

export const unswScraper: Scraper = {
  id: "unsw",
  hosts: [HOST],
  sourceIds: ["unsw-international-scholarships"],
  async scrape(ctx) {
    const page = ctx.pages.find((candidate) =>
      /(?:^|\.)unsw\.edu\.au$/i.test(hostOf(candidate.finalUrl || candidate.url)),
    )
    if (!page) return null
    return buildUnsw(page, ctx)
  },
}
