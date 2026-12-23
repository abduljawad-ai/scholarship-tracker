// Government of Ireland Postgraduate Scholarship Programme (research.ie). The
// page carries the 2025 call status, the funding breakdown and the 2024/2025
// key dates. The current call is closed and the dates are the last published
// round.
import type { Observation } from "../agent/types"
import { Evidence } from "./evidence"
import { makeDraft, type ScrapeContext, type ScrapeResult, type Scraper } from "./types"
import { cleanLines, hostOf, parseDateIn, type CleanLine } from "./text"

const HOST = "research.ie"

function nextLine(lines: CleanLine[], labelRe: RegExp): { label: CleanLine; value: CleanLine } | null {
  const index = lines.findIndex((line) => labelRe.test(line.clean))
  if (index < 0 || index + 1 >= lines.length) return null
  return { label: lines[index]!, value: lines[index + 1]! }
}

function buildIreland(page: Observation, ctx: ScrapeContext): ScrapeResult | null {
  const lines = cleanLines(page.text)
  const overviewLine = lines.find((line) =>
    /^The Government of Ireland Postgraduate Scholarship Programme is an established national initiative/i.test(
      line.clean,
    ),
  )
  const closedLine = lines.find((line) => /^CURRENT CALL CLOSED$/i.test(line.clean))
  if (!overviewLine || !closedLine) return null

  const evidence = new Evidence([page])
  const title =
    ctx.existing?.title?.trim() ||
    ctx.seed.title.trim() ||
    "Government of Ireland Postgraduate Scholarship Programme"
  const provider =
    ctx.existing?.provider?.trim() || ctx.seed.provider.trim() || "Research Ireland"

  const featureLines: CleanLine[] = []
  const featureStart = lines.findIndex((line) =>
    /^individual, prestigious awards for excellent research in the name of the applicant;/i.test(
      line.clean,
    ),
  )
  if (featureStart >= 0) {
    for (let i = featureStart; i < lines.length; i += 1) {
      const line = lines[i]!
      featureLines.push(line)
      if (/strategic funding partners\.$/i.test(line.clean)) break
    }
  }
  const details = [
    { type: "paragraph" as const, heading: "Program Overview", text: overviewLine.clean },
    ...(featureLines.length > 0
      ? [
          {
            type: "bullets" as const,
            heading: "Features",
            items: featureLines.map((line) => line.clean),
          },
        ]
      : []),
  ]
  const detailsStart = page.text.indexOf(overviewLine.raw)
  const detailsLast = featureLines[featureLines.length - 1]
  const detailsEnd = detailsLast ? page.text.indexOf(detailsLast.raw, detailsStart) : -1
  const detailsQuote =
    detailsLast && detailsStart >= 0 && detailsEnd >= 0
      ? page.text.slice(detailsStart, detailsEnd + detailsLast.raw.length)
      : overviewLine.raw
  evidence.add(page, "details", details, detailsQuote)

  const competitiveLine = lines.find((line) =>
    /The Government of Ireland Postgraduate Scholarship Programme is highly competitive, with an average success rate of 18% over the past five years\./i.test(
      line.clean,
    ),
  )
  const other = competitiveLine
    ? [
        "The Government of Ireland Postgraduate Scholarship Programme is highly competitive, with an average success rate of 18% over the past five years.",
      ]
    : []
  if (competitiveLine) evidence.add(page, "eligibility.other", other, competitiveLine.raw)

  const benefitLines: CleanLine[] = []
  const benefitStart = lines.findIndex((line) => /^a stipend of €22,000 per annum;$/i.test(line.clean))
  if (benefitStart >= 0) {
    for (let i = benefitStart; i < lines.length; i += 1) {
      const line = lines[i]!
      benefitLines.push(line)
      if (/eligible direct research expenses of €3,250 per annum\./i.test(line.clean)) break
    }
  }
  const otherBenefits = benefitLines.map((line) => line.clean)
  if (benefitLines.length > 0) {
    const start = page.text.indexOf(benefitLines[0]!.raw)
    const last = benefitLines[benefitLines.length - 1]!
    const endAt = page.text.indexOf(last.raw, start)
    if (start >= 0 && endAt >= 0) {
      evidence.add(page, "funding.otherBenefits", otherBenefits, page.text.slice(start, endAt + last.raw.length))
    }
  }

  const labelLine = lines.find((line) => /^2025 Call Document$/i.test(line.clean))
  const label = labelLine ? "2025" : null
  if (labelLine) evidence.add(page, "cycles[0].label", label, labelLine.raw)

  const open = nextLine(lines, /^Call open$/i)
  const opens = open ? parseDateIn(open.value.clean) : null
  if (open && opens) {
    evidence.add(page, "cycles[0].dates.opens", opens, `${open.label.raw}\n${open.value.raw}`)
  }
  const deadlineHit = nextLine(lines, /^Applicant deadline$/i)
  const deadline = deadlineHit ? parseDateIn(deadlineHit.value.clean) : null
  if (deadlineHit && deadline) {
    evidence.add(
      page,
      "cycles[0].dates.deadline",
      deadline,
      `${deadlineHit.label.raw}\n${deadlineHit.value.raw}`,
    )
  }
  const startHit = nextLine(lines, /^Award start date$/i)
  const studyStart = startHit ? parseDateIn(startHit.value.clean) : null
  if (startHit && studyStart) {
    evidence.add(
      page,
      "cycles[0].dates.studyStart",
      studyStart,
      `${startHit.label.raw}\n${startHit.value.raw}`,
    )
  }

  const draft = makeDraft({
    title,
    provider,
    providerType: "gov",
    country: ctx.existing?.country ?? "Ireland",
    eligibility: { other },
    funding: { otherBenefits },
    details,
    cycles: [
      {
        label,
        status: "closed",
        dates: { opens, deadline, resultsDate: null, studyStart },
        apply: { url: null, portalName: null, fee: null },
      },
    ],
  })
  return { draft, support: evidence.list() }
}

export const irelandScraper: Scraper = {
  id: "ireland",
  hosts: [HOST],
  sourceIds: ["government-of-ireland-postgraduate-scholarship"],
  async scrape(ctx) {
    const page = ctx.pages.find((candidate) =>
      /(?:^|\.)research\.ie$/i.test(hostOf(candidate.finalUrl || candidate.url)),
    )
    if (!page) return null
    return buildIreland(page, ctx)
  },
}
