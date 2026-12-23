// Aga Khan Foundation International Scholarship Programme (the.akdn). The page
// carries the overview, the eligibility criteria, the half-grant/half-loan
// award conditions and the 2026-2027 cycle status. The country list is kept in
// the page's own words and is not split into nationality codes.
import type { Observation } from "../agent/types"
import { Evidence } from "./evidence"
import { makeDraft, type ScrapeContext, type ScrapeResult, type Scraper } from "./types"
import { cleanLines, hostOf, levelsIn, type CleanLine } from "./text"

const HOST = "the.akdn"

function buildAkf(page: Observation, ctx: ScrapeContext): ScrapeResult | null {
  const lines = cleanLines(page.text)
  const overviewLine = lines.find((line) =>
    /^The Aga Khan Foundation’s International Scholarship Programme \(AKF ISP\) is an opportunity/i.test(
      line.clean,
    ),
  )
  const cycleLine = lines.find((line) =>
    /The 2026-2027 application cycle is now closed\./i.test(line.clean),
  )
  if (!overviewLine || !cycleLine) return null

  const evidence = new Evidence([page])
  const title =
    ctx.existing?.title?.trim() ||
    ctx.seed.title.trim() ||
    "Aga Khan Foundation International Scholarship Programme"
  const provider =
    ctx.existing?.provider?.trim() || ctx.seed.provider.trim() || "Aga Khan Foundation"

  const details = [
    { type: "paragraph" as const, heading: "Overview", text: overviewLine.clean },
  ]
  evidence.add(page, "details", details, overviewLine.raw)

  const criteriaLines: CleanLine[] = []
  const startIndex = lines.findIndex((line) => /^To be eligible for an AKF ISP award, you must:$/i.test(line.clean))
  if (startIndex >= 0) {
    for (let i = startIndex + 1; i < lines.length; i += 1) {
      const line = lines[i]!
      if (/^\*\*Awards are provided according to need/i.test(line.clean)) break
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
  }

  const degreeLine = criteriaLines.find((line) =>
    /hold a Bachelor’s degree or equivalent training\/professional experience/i.test(line.clean),
  )
  if (degreeLine) evidence.add(page, "eligibility.minDegree", "bachelor", degreeLine.raw)

  const levelLine = lines.find((line) =>
    /priority to Master’s programmes but will also consider applications for PhD studies/i.test(
      line.clean,
    ),
  )
  const fundedLevels = levelLine ? levelsIn(levelLine.clean) : []
  if (levelLine && fundedLevels.length > 0) {
    evidence.add(page, "fundedLevels", fundedLevels, levelLine.raw)
  }

  const awardLine = lines.find((line) =>
    /^AKF ISP awards are structured as half grant and half loan/i.test(line.clean),
  )
  const coverLine = lines.find((line) =>
    /^The award covers tuition expenses and student living expenses\./i.test(line.clean),
  )
  const otherBenefits = [awardLine?.clean, coverLine?.clean].filter(
    (value): value is string => value !== undefined,
  )
  if (awardLine && otherBenefits.length > 0) {
    evidence.add(page, "funding.type", "partial", awardLine.raw)
    const start = page.text.indexOf(awardLine.raw)
    const endAt = coverLine ? page.text.indexOf(coverLine.raw, start) : -1
    const quote =
      coverLine && start >= 0 && endAt >= 0
        ? page.text.slice(start, endAt + coverLine.raw.length)
        : awardLine.raw
    evidence.add(page, "funding.otherBenefits", otherBenefits, quote)
  }

  evidence.add(page, "cycles[0].label", "2026-2027", cycleLine.raw)

  const draft = makeDraft({
    title,
    provider,
    providerType: "foundation",
    country: ctx.existing?.country ?? "Pakistan",
    fundedLevels,
    eligibility: { minDegree: degreeLine ? "bachelor" : null, other },
    funding: { type: awardLine ? "partial" : "unknown", otherBenefits },
    details,
    cycles: [
      {
        label: "2026-2027",
        status: "closed",
        dates: { opens: null, deadline: null, resultsDate: null, studyStart: null },
        apply: { url: null, portalName: null, fee: null },
      },
    ],
  })
  return { draft, support: evidence.list() }
}

export const akfScraper: Scraper = {
  id: "akf",
  hosts: [HOST],
  sourceIds: ["akf-international-scholarship-programme"],
  async scrape(ctx) {
    const page = ctx.pages.find((candidate) =>
      /(?:^|\.)the\.akdn$/i.test(hostOf(candidate.finalUrl || candidate.url)),
    )
    if (!page) return null
    return buildAkf(page, ctx)
  },
}
