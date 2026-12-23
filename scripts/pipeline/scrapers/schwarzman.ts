// Schwarzman Scholars (schwarzmanscholars.org home page). The home page carries
// the one-year master's description and the programme mission; admissions dates
// and eligibility are on linked pages.
import type { Observation } from "../agent/types"
import { Evidence } from "./evidence"
import { makeDraft, type ScrapeContext, type ScrapeResult, type Scraper } from "./types"
import { cleanLines, hostOf, levelsIn } from "./text"

const HOST = "schwarzmanscholars.org"

function buildSchwarzman(page: Observation, ctx: ScrapeContext): ScrapeResult | null {
  const lines = cleanLines(page.text)
  const overviewLine = lines.find((line) =>
    /^Schwarzman Scholars is a prestigious one-year, fully funded master’s program in global affairs at Tsinghua University/i.test(
      line.clean,
    ),
  )
  if (!overviewLine) return null

  const evidence = new Evidence([page])
  const title =
    ctx.existing?.title?.trim() || ctx.seed.title.trim() || "Schwarzman Scholars Program"
  const provider =
    ctx.existing?.provider?.trim() ||
    ctx.seed.provider.trim() ||
    "Schwarzman College, Tsinghua University"

  const missionLine = lines.find((line) =>
    /^Schwarzman Scholars is the first scholarship created to respond to the geopolitical landscape/i.test(
      line.clean,
    ),
  )
  const details = [
    { type: "paragraph" as const, heading: "Program Overview", text: overviewLine.clean },
    ...(missionLine
      ? [{ type: "paragraph" as const, heading: "Mission", text: missionLine.clean }]
      : []),
  ]
  const start = page.text.indexOf(overviewLine.raw)
  const endAt = missionLine ? page.text.indexOf(missionLine.raw, start) : -1
  const detailsQuote =
    missionLine && start >= 0 && endAt >= 0
      ? page.text.slice(start, endAt + missionLine.raw.length)
      : overviewLine.raw
  evidence.add(page, "details", details, detailsQuote)

  const fundedLevels = levelsIn(overviewLine.clean).filter((level) => level === "master")
  if (fundedLevels.length > 0) evidence.add(page, "fundedLevels", fundedLevels, overviewLine.raw)
  if (/fully funded/i.test(overviewLine.clean)) {
    evidence.add(page, "funding.type", "fully-funded", overviewLine.raw)
  }

  const draft = makeDraft({
    title,
    provider,
    providerType: "university",
    country: ctx.existing?.country ?? "China",
    fundedLevels,
    funding: { type: "fully-funded" },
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

export const schwarzmanScraper: Scraper = {
  id: "schwarzman",
  hosts: [HOST],
  sourceIds: ["schwarzman-scholars-program"],
  async scrape(ctx) {
    const page = ctx.pages.find((candidate) =>
      /(?:^|\.)schwarzmanscholars\.org$/i.test(hostOf(candidate.finalUrl || candidate.url)),
    )
    if (!page) return null
    return buildSchwarzman(page, ctx)
  },
}
