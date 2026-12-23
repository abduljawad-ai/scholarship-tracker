// NL Scholarship (studyinnl.org). The page states the 2027-2028 application
// period is open, the non-EEA and bachelor's/master's scope, the four
// application criteria and the €5,000 first-year award that is not a full
// tuition scholarship. Institution deadlines are linked elsewhere.
import type { Observation } from "../agent/types"
import { Evidence } from "./evidence"
import { makeDraft, type ScrapeContext, type ScrapeResult, type Scraper } from "./types"
import { cleanLines, hostOf, levelsIn, type CleanLine } from "./text"

const HOST = "studyinnl.org"

function buildNl(page: Observation, ctx: ScrapeContext): ScrapeResult | null {
  const lines = cleanLines(page.text)
  const overviewLine = lines.find((line) =>
    /^The NL Scholarship is meant for international students from outside the European Economic Area \(EEA\)/i.test(
      line.clean,
    ),
  )
  const periodLine = lines.find((line) =>
    /^The application period for the 2027-2028 academic year is currently open\./i.test(line.clean),
  )
  if (!overviewLine || !periodLine) return null

  const evidence = new Evidence([page])
  const title = ctx.existing?.title?.trim() || ctx.seed.title.trim() || "NL Scholarship"
  const provider =
    ctx.existing?.provider?.trim() ||
    ctx.seed.provider.trim() ||
    "Dutch Ministry of Education, Culture and Science"

  const details = [
    { type: "paragraph" as const, heading: "About the Scholarship", text: overviewLine.clean },
  ]
  evidence.add(page, "details", details, overviewLine.raw)

  const fundedLevels = levelsIn(overviewLine.clean)
  if (fundedLevels.length > 0) {
    evidence.add(page, "fundedLevels", fundedLevels, overviewLine.raw)
  }

  const criteriaStart = lines.findIndex((line) =>
    /^Your nationality is non-EEA\.$/i.test(line.clean),
  )
  const criteriaLines: CleanLine[] = []
  if (criteriaStart >= 0) {
    for (let i = criteriaStart; i < lines.length; i += 1) {
      const line = lines[i]!
      if (/^Code of conduct$/i.test(line.clean)) break
      criteriaLines.push(line)
    }
  }
  const other = criteriaLines.map((line) => line.clean)
  if (criteriaLines.length > 0) {
    const start = page.text.indexOf(criteriaLines[0]!.raw)
    const last = criteriaLines[criteriaLines.length - 1]!
    const endAt = page.text.indexOf(last.raw, start)
    if (start >= 0 && endAt >= 0) {
      evidence.add(page, "eligibility.other", other, page.text.slice(start, endAt + last.raw.length))
    }
    evidence.add(page, "eligibility.nationalities", ["non-EEA"], criteriaLines[0]!.raw)
  }

  const amountLine = lines.find((line) =>
    /^The scholarship amounts to € 5,000\./i.test(line.clean),
  )
  const otherBenefits = amountLine
    ? ["€ 5,000 in the first year of studies (not a full-tuition scholarship)"]
    : []
  if (amountLine) {
    evidence.add(page, "funding.type", "partial", amountLine.raw)
    evidence.add(page, "funding.currency", "EUR", amountLine.raw)
    evidence.add(page, "funding.otherBenefits", otherBenefits, amountLine.raw)
  }

  evidence.add(page, "cycles[0].label", "2027-2028", periodLine.raw)
  evidence.add(page, "cycles[0].status", "open", periodLine.raw)

  const draft = makeDraft({
    title,
    provider,
    providerType: "gov",
    country: ctx.existing?.country ?? "Netherlands",
    fundedLevels,
    eligibility: { nationalities: criteriaLines.length > 0 ? ["non-EEA"] : [], other },
    funding: {
      type: amountLine ? "partial" : "unknown",
      currency: amountLine ? "EUR" : null,
      otherBenefits,
    },
    details,
    cycles: [
      {
        label: "2027-2028",
        status: "open",
        dates: { opens: null, deadline: null, resultsDate: null, studyStart: null },
        apply: { url: null, portalName: null, fee: null },
      },
    ],
  })
  return { draft, support: evidence.list() }
}

export const nlScraper: Scraper = {
  id: "nl",
  hosts: [HOST],
  sourceIds: ["netherlands-nl-scholarship"],
  async scrape(ctx) {
    const page = ctx.pages.find((candidate) =>
      /(?:^|\.)studyinnl\.org$/i.test(hostOf(candidate.finalUrl || candidate.url)),
    )
    if (!page) return null
    return buildNl(page, ctx)
  },
}
