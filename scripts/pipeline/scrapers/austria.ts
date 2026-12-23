// Austrian Database for Scholarships and Research Grants (grants.at). The
// captured page is the database's own landing shell with navigation only; no
// single programme's dates, funding or eligibility appear in the text. The
// scraper claims the source and publishes nothing new so the existing record
// is kept and the model path is skipped.
import type { Observation } from "../agent/types"
import { makeDraft, type ScrapeContext, type ScrapeResult, type Scraper } from "./types"
import { hostOf } from "./text"

const HOST = "grants.at"

function buildAustria(page: Observation, ctx: ScrapeContext): ScrapeResult | null {
  if (!/grants\.at - Austrian Database for Scholarships and Research Grants/.test(page.text)) {
    return null
  }

  const title = ctx.existing?.title?.trim() || ctx.seed.title.trim() || "Ernst Mach Grant"
  const provider = ctx.existing?.provider?.trim() || ctx.seed.provider.trim() || "OeAD"

  const draft = makeDraft({
    title,
    provider,
    providerType: ctx.existing?.providerType ?? "gov",
    country: ctx.existing?.country ?? "Austria",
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

export const austriaScraper: Scraper = {
  id: "austria",
  hosts: [HOST],
  sourceIds: ["austrian-development-cooperation-scholarships"],
  async scrape(ctx) {
    const page = ctx.pages.find((candidate) =>
      /(?:^|\.)grants\.at$/i.test(hostOf(candidate.finalUrl || candidate.url)),
    )
    if (!page) return null
    return buildAustria(page, ctx)
  },
}
