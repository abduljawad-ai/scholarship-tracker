// Australia Awards Pakistan (australiaawardspakistan.org). The country home
// page only carries the reopening status; deadlines and the award package live
// on separate pages, so nothing else is published from this page.
import type { Observation } from "../agent/types"
import { Evidence } from "./evidence"
import { makeDraft, type ScrapeContext, type ScrapeResult, type Scraper } from "./types"
import { cleanLines, hostOf } from "./text"

const HOST = "australiaawardspakistan.org"

function buildAustralia(page: Observation, ctx: ScrapeContext): ScrapeResult | null {
  const lines = cleanLines(page.text)
  const statusLine = lines.find((line) =>
    /Applications for Australia Awards Scholarships will reopen in early 2027/i.test(line.clean),
  )
  if (!statusLine) return null

  const evidence = new Evidence([page])
  const details = [
    { type: "paragraph" as const, heading: "Program Status", text: statusLine.clean },
  ]
  evidence.add(page, "details", details, statusLine.raw)

  const title =
    ctx.existing?.title?.trim() ||
    ctx.seed.title.trim() ||
    "Australia Awards Scholarships - Pakistan"
  const provider =
    ctx.existing?.provider?.trim() ||
    ctx.seed.provider.trim() ||
    "Australian Government Department of Foreign Affairs and Trade (DFAT)"

  const draft = makeDraft({
    title,
    provider,
    providerType: "gov",
    country: ctx.existing?.country ?? "Australia",
    details,
    cycles: [
      {
        label: null,
        status: "upcoming",
        dates: { opens: null, deadline: null, resultsDate: null, studyStart: null },
        apply: { url: null, portalName: null, fee: null },
      },
    ],
  })
  return { draft, support: evidence.list() }
}

export const australiaScraper: Scraper = {
  id: "australia",
  hosts: [HOST],
  sourceIds: ["australia-awards-pakistan-intake"],
  async scrape(ctx) {
    const page = ctx.pages.find((candidate) =>
      /(?:^|\.)australiaawardspakistan\.org$/i.test(hostOf(candidate.finalUrl || candidate.url)),
    )
    if (!page) return null
    return buildAustralia(page, ctx)
  },
}
