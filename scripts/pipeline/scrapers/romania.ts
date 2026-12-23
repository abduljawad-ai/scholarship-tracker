// Romanian Government Scholarships (scholarships.studyinromania.gov.ro). The
// home page states the programme name, the annual non-EU scholarship and the
// minimum average of 7 / "Good". Deadlines live on the separate programme page.
import type { Observation } from "../agent/types"
import { Evidence } from "./evidence"
import { makeDraft, type ScrapeContext, type ScrapeResult, type Scraper } from "./types"
import { cleanLines, hostOf } from "./text"

const HOST = "studyinromania.gov.ro"

function buildRomania(page: Observation, ctx: ScrapeContext): ScrapeResult | null {
  const lines = cleanLines(page.text)
  const aboutLine = lines.find((line) => /annual scholarship programme for foreign citizens/i.test(line.clean))
  const eligibilityLine = lines.find((line) =>
    /Each year, the Romanian Government, through the Ministry of Foreign Affairs, provides a number of scholarships/i.test(
      line.clean,
    ),
  )
  if (!aboutLine && !eligibilityLine) return null

  const evidence = new Evidence([page])
  const title =
    ctx.existing?.title?.trim() ||
    ctx.seed.title.trim() ||
    "Ministry of Foreign Affairs Scholarships for non-EU citizens"
  const provider =
    ctx.existing?.provider?.trim() ||
    ctx.seed.provider.trim() ||
    "Ministry of Foreign Affairs (MAE), Romania"

  const details = aboutLine
    ? [{ type: "paragraph" as const, heading: "About the programme", text: aboutLine.clean }]
    : undefined
  if (aboutLine && details) evidence.add(page, "details", details, aboutLine.raw)

  const nationalities = ["non-EU"]
  const other: string[] = []
  if (eligibilityLine) {
    evidence.add(page, "eligibility.nationalities", nationalities, eligibilityLine.raw)
    other.push(eligibilityLine.clean)
    evidence.add(page, "eligibility.other", other, eligibilityLine.raw)
    evidence.add(page, "eligibility.minMarks", "7", eligibilityLine.raw)
  }

  const draft = makeDraft({
    title,
    provider,
    providerType: "gov",
    country: ctx.existing?.country ?? "Romania",
    eligibility: { nationalities, minMarks: eligibilityLine ? "7" : null, other },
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

export const romaniaScraper: Scraper = {
  id: "romania",
  hosts: [HOST],
  sourceIds: ["romanian-government-scholarships"],
  async scrape(ctx) {
    const page = ctx.pages.find((candidate) =>
      /(?:^|\.)studyinromania\.gov\.ro$/i.test(hostOf(candidate.finalUrl || candidate.url)),
    )
    if (!page) return null
    return buildRomania(page, ctx)
  },
}
