// IsDB Scholarship Programs (isdb.org/scholarships). The overview page carries
// the 2027-2028 announcement and the list of programmes; the detailed award
// pages are linked elsewhere and are not read here.
import type { Observation } from "../agent/types"
import { Evidence } from "./evidence"
import { makeDraft, type ScrapeContext, type ScrapeResult, type Scraper } from "./types"
import { cleanLines, hostOf } from "./text"

const HOST = "isdb.org"

function buildIsdb(page: Observation, ctx: ScrapeContext): ScrapeResult | null {
  const lines = cleanLines(page.text)
  const announceLine = lines.find((line) =>
    /^The Islamic Development Bank \(IsDB\) is pleased to announce the opening of applications for its Scholarship Programs for the Academic Year 2027-2028\./i.test(
      line.clean,
    ),
  )
  if (!announceLine) return null

  const evidence = new Evidence([page])
  const title =
    ctx.existing?.title?.trim() || ctx.seed.title.trim() || "IsDB Scholarship Programs 2027-2028"
  const provider =
    ctx.existing?.provider?.trim() || ctx.seed.provider.trim() || "Islamic Development Bank (IsDB)"

  const details = [
    { type: "paragraph" as const, heading: "Program Announcement", text: announceLine.clean },
  ]
  evidence.add(page, "details", details, announceLine.raw)
  evidence.add(page, "cycles[0].label", "2027-2028", announceLine.raw)

  const draft = makeDraft({
    title,
    provider,
    providerType: "org",
    country: ctx.existing?.country ?? "International",
    details,
    cycles: [
      {
        label: "2027-2028",
        status: null,
        dates: { opens: null, deadline: null, resultsDate: null, studyStart: null },
        apply: { url: null, portalName: null, fee: null },
      },
    ],
  })
  return { draft, support: evidence.list() }
}

export const isdbScraper: Scraper = {
  id: "isdb",
  hosts: [HOST],
  sourceIds: ["isdb-scholarship-programmes"],
  async scrape(ctx) {
    const page = ctx.pages.find((candidate) =>
      /(?:^|\.)isdb\.org$/i.test(hostOf(candidate.finalUrl || candidate.url)),
    )
    if (!page) return null
    return buildIsdb(page, ctx)
  },
}
