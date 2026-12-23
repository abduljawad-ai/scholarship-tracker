// Stefan Banach Scholarship Programme (nawa.gov.pl). The page states the
// second-cycle Polish/English scope, the PLN 2,500 monthly scholarship, the
// tuition exemption, preparatory course, travel allowance and language course,
// and that 36 Polish Aid countries are eligible with the list in the call.
import type { Observation } from "../agent/types"
import { Evidence } from "./evidence"
import { makeDraft, type ScrapeContext, type ScrapeResult, type Scraper } from "./types"
import { cleanLines, hostOf, type CleanLine } from "./text"

const HOST = "nawa.gov.pl"

function buildPoland(page: Observation, ctx: ScrapeContext): ScrapeResult | null {
  const lines = cleanLines(page.text)
  const overviewLine = lines.find((line) =>
    /^Banach NAWA programme offers scholarships for full-time second-cycle studies/i.test(
      line.clean,
    ),
  )
  const goalLine = lines.find((line) =>
    /^Our main goal is to support the socio-economic development of developing countries/i.test(
      line.clean,
    ),
  )
  if (!overviewLine) return null

  const evidence = new Evidence([page])
  const title =
    ctx.existing?.title?.trim() || ctx.seed.title.trim() || "Stefan Banach Scholarship Programme"
  const provider =
    ctx.existing?.provider?.trim() ||
    ctx.seed.provider.trim() ||
    "Polish National Agency for Academic Exchange (NAWA)"

  const details = [
    { type: "paragraph" as const, heading: "About the programme", text: overviewLine.clean },
    ...(goalLine
      ? [{ type: "paragraph" as const, heading: "Programme goal", text: goalLine.clean }]
      : []),
  ]
  const detailsEnd = goalLine ?? overviewLine
  const detailsStart = page.text.indexOf(overviewLine.raw)
  const detailsEndAt = page.text.indexOf(detailsEnd.raw, detailsStart)
  const detailsQuote =
    detailsStart >= 0 && detailsEndAt >= 0
      ? page.text.slice(detailsStart, detailsEndAt + detailsEnd.raw.length)
      : overviewLine.raw
  evidence.add(page, "details", details, detailsQuote)

  const benefitStart = lines.findIndex((line) =>
    /^monthly scholarship of PLN 2,500$/i.test(line.clean),
  )
  const benefitLines: CleanLine[] = []
  if (benefitStart >= 0) {
    for (let i = benefitStart; i < lines.length; i += 1) {
      const line = lines[i]!
      if (/^Who can apply\?$/i.test(line.clean)) break
      benefitLines.push(line)
    }
  }
  const otherBenefits = benefitLines.map((line) => line.clean)
  const monthlyLine = benefitLines[0]
  if (benefitLines.length > 0 && monthlyLine) {
    const start = page.text.indexOf(monthlyLine.raw)
    const last = benefitLines[benefitLines.length - 1]!
    const endAt = page.text.indexOf(last.raw, start)
    const quote =
      start >= 0 && endAt >= 0 ? page.text.slice(start, endAt + last.raw.length) : monthlyLine.raw
    evidence.add(page, "funding.monthlyStipend", 2500, monthlyLine.raw)
    evidence.add(page, "funding.currency", "PLN", monthlyLine.raw)
    evidence.add(page, "funding.otherBenefits", otherBenefits, quote)
  }

  const countriesLine = lines.find((line) =>
    /^The programme is open to citizens of 36 countries covered by Polish Aid/i.test(line.clean),
  )
  const callLine = lines.find((line) =>
    /^The full list of eligible countries is available in the call announcement\./i.test(
      line.clean,
    ),
  )
  const other: string[] = []
  if (countriesLine) other.push(countriesLine.clean)
  if (callLine) other.push(callLine.clean)
  if (countriesLine && callLine) {
    const start = page.text.indexOf(countriesLine.raw)
    const endAt = page.text.indexOf(callLine.raw, start)
    const quote =
      start >= 0 && endAt >= 0
        ? page.text.slice(start, endAt + callLine.raw.length)
        : countriesLine.raw
    evidence.add(page, "eligibility.other", other, quote)
  }

  const draft = makeDraft({
    title,
    provider,
    providerType: "gov",
    country: ctx.existing?.country ?? "Poland",
    eligibility: { other },
    funding: {
      monthlyStipend: monthlyLine ? 2500 : null,
      currency: monthlyLine ? "PLN" : null,
      otherBenefits,
    },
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

export const polandScraper: Scraper = {
  id: "poland",
  hosts: [HOST],
  sourceIds: ["poland-nawa-banach-scholarship"],
  async scrape(ctx) {
    const page = ctx.pages.find((candidate) =>
      /(?:^|\.)nawa\.gov\.pl$/i.test(hostOf(candidate.finalUrl || candidate.url)),
    )
    if (!page) return null
    return buildPoland(page, ctx)
  },
}
