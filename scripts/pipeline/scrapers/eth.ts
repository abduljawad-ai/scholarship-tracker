// ETH Zurich Excellence Scholarship & Opportunity Programme (ethz.ch). The
// page states the Master's-only scope, the November 2026 application window,
// the top-10% grade requirement, the CHF scholarship plus tuition waiver, and
// the 2027/28 award count. Decisions are "end of March" with no date.
import type { Observation } from "../agent/types"
import { Evidence } from "./evidence"
import { makeDraft, type ScrapeContext, type ScrapeResult, type Scraper } from "./types"
import { cleanLines, hostOf, levelsIn, parseDateRangeIn } from "./text"

const HOST = "ethz.ch"

function sliceBetween(page: Observation, first: { raw: string }, last: { raw: string }): string {
  const start = page.text.indexOf(first.raw)
  const endAt = page.text.indexOf(last.raw, start)
  if (start < 0 || endAt < 0) return first.raw
  return page.text.slice(start, endAt + last.raw.length)
}

function buildEth(page: Observation, ctx: ScrapeContext): ScrapeResult | null {
  const lines = cleanLines(page.text)
  const levelLine = lines.find((line) =>
    /^ETH Zurich supports excellent Master's students \(no MAS\) with the following scholarship programme:/i.test(
      line.clean,
    ),
  )
  const overviewLine = lines.find((line) =>
    /^The Excellence Scholarship & Opportunity Programme \(ESOP\) supports students/i.test(
      line.clean,
    ),
  )
  const windowLine = lines.find((line) =>
    /^The next application window is open Nov, 1 - Nov, 30 2026/i.test(line.clean),
  )
  if (!levelLine || !overviewLine || !windowLine) return null

  const range = parseDateRangeIn(windowLine.clean)
  if (!range.start && !range.end) return null

  const evidence = new Evidence([page])
  const title =
    ctx.existing?.title?.trim() ||
    ctx.seed.title.trim() ||
    "Excellence Scholarship & Opportunity Programme (ESOP)"
  const provider =
    ctx.existing?.provider?.trim() || ctx.seed.provider.trim() || "ETH Zurich"

  const details = [
    { type: "paragraph" as const, heading: "Program Overview", text: overviewLine.clean },
  ]
  evidence.add(page, "details", details, overviewLine.raw)

  const fundedLevels = levelsIn(levelLine.clean)
  if (fundedLevels.length > 0) evidence.add(page, "fundedLevels", fundedLevels, levelLine.raw)

  const gradeLine = lines.find((line) =>
    /^1\. Very good result in Bachelor’s degree programme/i.test(line.clean),
  )
  const enrolledLine = lines.find((line) =>
    /^If you are already enrolled in a Master's degree programme, or hold a Master degree, you are not eligible for ESOP\./i.test(
      line.clean,
    ),
  )
  const firstWindowLine = lines.find((line) =>
    /^For an ESOP Scholarship you must apply within the first application window\./i.test(
      line.clean,
    ),
  )
  const other: string[] = []
  if (enrolledLine) other.push(enrolledLine.clean)
  if (firstWindowLine) other.push(firstWindowLine.clean)
  if (enrolledLine && firstWindowLine) {
    evidence.add(page, "eligibility.other", other, sliceBetween(page, enrolledLine, firstWindowLine))
  }
  const minMarks = gradeLine
    ? "top 10% of Bachelor's degree programme = grade A"
    : null
  if (gradeLine && minMarks) evidence.add(page, "eligibility.minMarks", minMarks, gradeLine.raw)
  if (gradeLine) evidence.add(page, "eligibility.minDegree", "bachelor", gradeLine.raw)

  const fundingLine = lines.find((line) =>
    /^The Excellence Scholarship\/ESOP consists of a scholarship covering living and study expenses/i.test(
      line.clean,
    ),
  )
  const otherBenefits = [
    "mentorship and a network of the ETH Foundation",
    "CHF 12'000 per semester (from HS27 onwards CHF 13'500)",
    "tuition fee waiver",
  ]
  if (fundingLine) {
    evidence.add(page, "funding.type", "fully-funded", overviewLine.raw)
    evidence.add(page, "funding.currency", "CHF", fundingLine.raw)
    evidence.add(
      page,
      "funding.otherBenefits",
      otherBenefits,
      sliceBetween(page, overviewLine, fundingLine),
    )
  }

  const preProposalLine = lines.find((line) =>
    /^In addition to the documents for the Master admission you will need to upload a pre-proposal/i.test(
      line.clean,
    ),
  )
  const referencesLine = lines.find((line) =>
    /^If your study programme does not ask for references you must name two reference persons/i.test(
      line.clean,
    ),
  )
  const documents: string[] = []
  if (preProposalLine) documents.push("pre-proposal for your master thesis")
  if (referencesLine) {
    documents.push(
      "two reference persons (full professors) if your study programme does not ask for references",
    )
  }
  if (preProposalLine && referencesLine) {
    evidence.add(page, "guide.documents", documents, sliceBetween(page, preProposalLine, referencesLine))
  }

  const labelLine = lines.find((line) =>
    /^For the start in the academic year 2027\/28 there will be assigned approximately 60 ESOP scholarships\./i.test(
      line.clean,
    ),
  )
  const label = labelLine ? "2027/28" : null
  if (labelLine && label) evidence.add(page, "cycles[0].label", label, labelLine.raw)
  if (range.start) evidence.add(page, "cycles[0].dates.opens", range.start, windowLine.raw)
  if (range.end) evidence.add(page, "cycles[0].dates.deadline", range.end, windowLine.raw)

  const draft = makeDraft({
    title,
    provider,
    providerType: "university",
    country: ctx.existing?.country ?? "Switzerland",
    fundedLevels,
    eligibility: {
      minDegree: gradeLine ? "bachelor" : null,
      minMarks,
      other,
    },
    funding: {
      type: fundingLine ? "fully-funded" : "unknown",
      currency: fundingLine ? "CHF" : null,
      otherBenefits: fundingLine ? otherBenefits : [],
    },
    guide: { documents },
    details,
    cycles: [
      {
        label,
        status: null,
        dates: { opens: range.start, deadline: range.end, resultsDate: null, studyStart: null },
        apply: { url: null, portalName: null, fee: null },
      },
    ],
  })
  return { draft, support: evidence.list() }
}

export const ethScraper: Scraper = {
  id: "eth",
  hosts: [HOST],
  sourceIds: ["eth-zurich-excellence-scholarship-esop"],
  async scrape(ctx) {
    const page = ctx.pages.find((candidate) =>
      /(?:^|\.)ethz\.ch$/i.test(hostOf(candidate.finalUrl || candidate.url)),
    )
    if (!page) return null
    return buildEth(page, ctx)
  },
}
