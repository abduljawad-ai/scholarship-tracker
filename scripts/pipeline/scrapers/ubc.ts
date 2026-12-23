// UBC International Scholars Program (you.ubc.ca). The page states the
// programme is closed for September 2027, the leadership/academic/financial
// need scope, the international-student and secondary-school requirements, the
// December 2 and January 31 deadlines, and the February–April decision window.
// No award amount is stated on the page.
import type { Observation } from "../agent/types"
import { Evidence } from "./evidence"
import { makeDraft, type ScrapeContext, type ScrapeResult, type Scraper } from "./types"
import { cleanLines, hostOf, type CleanLine } from "./text"

const HOST = "ubc.ca"

function buildUbc(page: Observation, ctx: ScrapeContext): ScrapeResult | null {
  const lines = cleanLines(page.text)
  const overviewLine = lines.find((line) =>
    /^The UBC International Scholars Program is for international students who have demonstrated leadership qualities/i.test(
      line.clean,
    ),
  )
  const closedLine = lines.find((line) =>
    /^Applications for September 2027 are now closed\.$/i.test(line.clean),
  )
  if (!overviewLine || !closedLine) return null

  const evidence = new Evidence([page])
  const title =
    ctx.existing?.title?.trim() || ctx.seed.title.trim() || "UBC International Scholars Program"
  const provider =
    ctx.existing?.provider?.trim() || ctx.seed.provider.trim() || "University of British Columbia"

  const details = [
    { type: "paragraph" as const, heading: "About the Program", text: overviewLine.clean },
  ]
  evidence.add(page, "details", details, overviewLine.raw)

  const requirementLines: CleanLine[] = []
  for (const re of [
    /^You are an international student who will be studying in Canada on a Canadian study permit\.$/i,
    /^You are entering UBC directly from an accredited secondary school\.$/i,
    /^Applicants for 2027 Winter session must have graduated from high school no earlier than June 2026\.$/i,
    /^You are applying for your first undergraduate degree\.$/i,
  ]) {
    const line = lines.find((candidate) => re.test(candidate.clean))
    if (line) requirementLines.push(line)
  }
  const financialLine = lines.find((line) =>
    /^You can prove a significant level of financial need\./i.test(line.clean),
  )
  if (financialLine) requirementLines.push(financialLine)
  const englishLine = lines.find((line) =>
    /^You meet UBC’s English Language Admission Standard\./i.test(line.clean),
  )
  if (englishLine) requirementLines.push(englishLine)

  const other = requirementLines.map((line) => line.clean)
  if (requirementLines.length > 0) {
    const sorted = [...requirementLines].sort(
      (a, b) => page.text.indexOf(a.raw) - page.text.indexOf(b.raw),
    )
    const quoteStart = page.text.indexOf(sorted[0]!.raw)
    const last = sorted[sorted.length - 1]!
    const quoteEnd = page.text.indexOf(last.raw, quoteStart)
    evidence.add(
      page,
      "eligibility.other",
      other,
      quoteStart >= 0 && quoteEnd >= 0
        ? page.text.slice(quoteStart, quoteEnd + last.raw.length)
        : sorted[0]!.raw,
    )
  }

  evidence.add(page, "cycles[0].label", "2027", closedLine.raw)
  evidence.add(page, "cycles[0].status", "closed", closedLine.raw)

  const resultsLine = lines.find((line) =>
    /^Results will be released on a rolling basis throughout the months of February – April\./i.test(
      line.clean,
    ),
  )
  const resultsText = resultsLine
    ? "Results are released on a rolling basis from February to April, with all decisions by early to mid-April."
    : null
  if (resultsLine && resultsText) {
    evidence.add(page, "guide.tips", [resultsText], resultsLine.raw)
  }

  const draft = makeDraft({
    title,
    provider,
    providerType: "university",
    country: ctx.existing?.country ?? "Canada",
    eligibility: { other },
    guide: { tips: resultsText ? [resultsText] : [] },
    details,
    cycles: [
      {
        label: "2027",
        status: "closed",
        dates: { opens: null, deadline: null, resultsDate: null, studyStart: null },
        apply: { url: null, portalName: null, fee: null },
      },
    ],
  })
  return { draft, support: evidence.list() }
}

export const ubcScraper: Scraper = {
  id: "ubc",
  hosts: [HOST],
  sourceIds: ["ubc-international-scholars-program"],
  async scrape(ctx) {
    const page = ctx.pages.find((candidate) =>
      /(?:^|\.)ubc\.ca$/i.test(hostOf(candidate.finalUrl || candidate.url)),
    )
    if (!page) return null
    return buildUbc(page, ctx)
  },
}
