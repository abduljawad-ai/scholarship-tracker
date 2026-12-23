// Lester B. Pearson International Student Scholarships (utoronto.ca). The page
// states the four-year award, the international-student eligibility and school
// nomination rules, the September 2027 entry, the three 2026 deadlines and the
// late-January to April 2027 decision window.
import type { Observation } from "../agent/types"
import { Evidence } from "./evidence"
import { makeDraft, type ScrapeContext, type ScrapeResult, type Scraper } from "./types"
import { cleanLines, hostOf, parseDateIn, type CleanLine } from "./text"

const HOST = "utoronto.ca"

function buildToronto(page: Observation, ctx: ScrapeContext): ScrapeResult | null {
  const lines = cleanLines(page.text)
  const overviewLine = lines.find((line) =>
    /^Join a global community of exceptional changemakers\. The Lester B\. Pearson International Scholarship/i.test(
      line.clean,
    ),
  )
  const eligibilityStart = lines.findIndex((line) =>
    /^To be eligible to apply to the Pearson International Scholarship, you must be:$/i.test(
      line.clean,
    ),
  )
  if (!overviewLine || eligibilityStart < 0) return null

  const eligibilityLines: CleanLine[] = []
  for (let i = eligibilityStart + 1; i < lines.length; i += 1) {
    const line = lines[i]!
    if (/^Students who are already attending post-secondary studies/i.test(line.clean)) {
      eligibilityLines.push(line)
      break
    }
    eligibilityLines.push(line)
  }
  if (eligibilityLines.length === 0) return null

  const evidence = new Evidence([page])
  const title =
    ctx.existing?.title?.trim() ||
    ctx.seed.title.trim() ||
    "Lester B. Pearson International Student Scholarships"
  const provider =
    ctx.existing?.provider?.trim() || ctx.seed.provider.trim() || "University of Toronto"

  const details = [
    { type: "paragraph" as const, heading: "About the Scholarship", text: overviewLine.clean },
  ]
  evidence.add(page, "details", details, overviewLine.raw)

  const nominationLine = lines.find((line) =>
    /^High schools can only nominate one student per year\.$/i.test(line.clean),
  )
  const other = eligibilityLines.map((line) => line.clean)
  const start = page.text.indexOf(eligibilityLines[0]!.raw)
  const endAt = page.text.indexOf(eligibilityLines[eligibilityLines.length - 1]!.raw, start)
  if (start >= 0 && endAt >= 0) {
    evidence.add(
      page,
      "eligibility.other",
      other,
      page.text.slice(start, endAt + eligibilityLines[eligibilityLines.length - 1]!.raw.length),
    )
  }
  if (nominationLine) {
    other.push(nominationLine.clean)
    evidence.add(page, "eligibility.other", [nominationLine.clean], nominationLine.raw)
  }

  const awardLine = lines.find((line) =>
    /^The Pearson International Student Scholarships cover tuition, books, incidental fees and full residence support for four years\./i.test(
      line.clean,
    ),
  )
  const otherBenefits = awardLine
    ? ["tuition", "books", "incidental fees", "full residence support for four years"]
    : []
  if (awardLine) {
    evidence.add(page, "fundedLevels", ["bachelor"], awardLine.raw)
    evidence.add(page, "funding.otherBenefits", otherBenefits, awardLine.raw)
  }

  const timelineStart = lines.findIndex((line) => /^Important dates and deadlines$/i.test(line.clean))
  const timelineLines: CleanLine[] = []
  if (timelineStart >= 0) {
    for (let i = timelineStart + 1; i < lines.length; i += 1) {
      const line = lines[i]!
      if (!/(?:deadline|deadlines):/i.test(line.clean)) break
      timelineLines.push(line)
    }
  }
  const timeline = timelineLines.map((line) => line.clean)
  if (timelineLines.length > 0) {
    const quoteStart = page.text.indexOf(timelineLines[0]!.raw)
    const last = timelineLines[timelineLines.length - 1]!
    const quoteEnd = page.text.indexOf(last.raw, quoteStart)
    evidence.add(
      page,
      "guide.timeline",
      timeline,
      quoteStart >= 0 && quoteEnd >= 0
        ? page.text.slice(quoteStart, quoteEnd + last.raw.length)
        : timelineLines[0]!.raw,
    )
  }

  const labelLine = lines.find((line) =>
    /^beginning your studies at the University of Toronto in September 2027\.$/i.test(line.clean),
  )
  const label = labelLine ? "2027" : null
  if (labelLine && label) evidence.add(page, "cycles[0].label", label, labelLine.raw)

  const openLine = lines.find((line) =>
    /^Schools that have previously participated will receive access to the nomination form beginning July 6, 2026\./i.test(
      line.clean,
    ),
  )
  const opens = openLine ? parseDateIn(openLine.clean) : null
  if (openLine && opens) evidence.add(page, "cycles[0].dates.opens", opens, openLine.raw)

  const deadlineLine = lines.find((line) =>
    /^The deadline to complete the Pearson International Scholarship application and submit all required documentation is November 6, 2026\./i.test(
      line.clean,
    ),
  )
  const deadline = deadlineLine ? parseDateIn(deadlineLine.clean) : null
  if (deadlineLine && deadline) {
    evidence.add(page, "cycles[0].dates.deadline", deadline, deadlineLine.raw)
  }

  const draft = makeDraft({
    title,
    provider,
    providerType: "university",
    country: ctx.existing?.country ?? "Canada",
    fundedLevels: awardLine ? ["bachelor"] : [],
    eligibility: { other },
    funding: { otherBenefits },
    guide: { timeline },
    details,
    cycles: [
      {
        label,
        status: null,
        dates: { opens, deadline, resultsDate: null, studyStart: null },
        apply: { url: null, portalName: null, fee: null },
      },
    ],
  })
  return { draft, support: evidence.list() }
}

export const torontoScraper: Scraper = {
  id: "toronto",
  hosts: [HOST],
  sourceIds: ["utoronto-lester-b-pearson-scholarship"],
  async scrape(ctx) {
    const page = ctx.pages.find((candidate) =>
      /(?:^|\.)utoronto\.ca$/i.test(hostOf(candidate.finalUrl || candidate.url)),
    )
    if (!page) return null
    return buildToronto(page, ctx)
  },
}
