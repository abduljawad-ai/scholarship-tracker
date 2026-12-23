// Gates Cambridge (gatescambridge.org home page). The home page only carries
// the programme's one-paragraph description; deadlines, funding and eligibility
// live on linked pages this scraper does not read.
import type { Observation } from "../agent/types"
import { Evidence } from "./evidence"
import { makeDraft, type ScrapeContext, type ScrapeResult, type Scraper } from "./types"
import { cleanLines, hostOf } from "./text"

const HOST = "gatescambridge.org"

function buildGates(page: Observation, ctx: ScrapeContext): ScrapeResult | null {
  const lines = cleanLines(page.text)
  const overview = lines.find((line) =>
    /^Gates Cambridge is an international scholarship programme at the University of Cambridge/i.test(
      line.clean,
    ),
  )
  if (!overview) return null

  const evidence = new Evidence([page])
  const title = ctx.existing?.title?.trim() || ctx.seed.title.trim() || "Gates Cambridge Scholarship"
  const provider =
    ctx.existing?.provider?.trim() || ctx.seed.provider.trim() || "Gates Cambridge Trust"

  const details = [
    { type: "paragraph" as const, heading: "About the Scholarship", text: overview.clean },
  ]
  evidence.add(page, "details", details, overview.raw)

  const draft = makeDraft({
    title,
    provider,
    providerType: "foundation",
    country: ctx.existing?.country ?? "United Kingdom",
    details,
    cycles: [
      {
        label: null,
        status: null,
        dates: { opens: null, deadline: null, resultsDate: null, studyStart: null },
        apply: { url: null, portalName: null, fee: null },
      },
    ],
  })
  return { draft, support: evidence.list() }
}

export const gatesScraper: Scraper = {
  id: "gates",
  hosts: [HOST],
  sourceIds: ["gates-cambridge-scholarship"],
  async scrape(ctx) {
    const page = ctx.pages.find((candidate) =>
      /(?:^|\.)gatescambridge\.org$/i.test(hostOf(candidate.finalUrl || candidate.url)),
    )
    if (!page) return null
    return buildGates(page, ctx)
  },
}
