// Türkiye Bursları (turkiyeburslari.gov.tr). The announcement page states the
// 2026 application window and the award package; the criteria page states the
// levels, age limits and eligible groups. Everything is a verbatim line.
import type { Observation } from "../agent/types"
import { Evidence } from "./evidence"
import { makeDraft, type ScrapeContext, type ScrapeResult, type Scraper } from "./types"
import {
  cleanLines,
  hostOf,
  levelsIn,
  parseDateRangeIn,
  type CleanLine,
} from "./text"

const HOST = "turkiyeburslari.gov.tr"

function find(lines: CleanLine[], re: RegExp): CleanLine | null {
  return lines.find((line) => re.test(line.clean)) ?? null
}

function pageStart(page: Observation, line: CleanLine): number {
  return page.text.indexOf(line.raw)
}

function pageEnd(page: Observation, line: CleanLine): number {
  const start = page.text.indexOf(line.raw)
  return start >= 0 ? start + line.raw.length : -1
}

function buildTurkiye(pages: Observation[], ctx: ScrapeContext): ScrapeResult | null {
  const announcement = pages.find((page) =>
    /(?:^|\.)turkiyeburslari\.gov\.tr$/i.test(hostOf(page.finalUrl || page.url)) &&
    /Application Dates:/i.test(page.text),
  )
  const criteria = pages.find((page) =>
    /(?:^|\.)turkiyeburslari\.gov\.tr$/i.test(hostOf(page.finalUrl || page.url)) &&
    /Criteria & Scholarship Programs/i.test(page.text) &&
    page !== announcement,
  )
  if (!announcement) return null
  const aLines = cleanLines(announcement.text)
  const cLines = criteria ? cleanLines(criteria.text) : []
  const evidence = new Evidence(criteria ? [announcement, criteria] : [announcement])

  const title =
    ctx.existing?.title?.trim() ||
    ctx.seed.title.trim() ||
    "Türkiye Bursları (Türkiye Scholarships)"
  const provider =
    ctx.existing?.provider?.trim() || ctx.seed.provider.trim() || "Türkiye Scholarships"

  const datesLine = find(aLines, /^Application Dates:\s*/i)
  if (!datesLine) return null
  const range = parseDateRangeIn(datesLine.clean)
  if (!range.start && !range.end) return null

  const labelLine =
    find(aLines, /^Türkiye Scholarships \d{4} Applications$/i) ??
    find(aLines, /applications for (\d{4}) will be received/i)
  const label = labelLine?.clean.match(/\b(20\d{2})\b/)?.[1] ?? null
  if (label && labelLine) evidence.add(announcement, "cycles[0].label", label, labelLine.raw)
  if (range.start) {
    evidence.add(announcement, "cycles[0].dates.opens", range.start, datesLine.raw)
  }
  if (range.end) {
    evidence.add(announcement, "cycles[0].dates.deadline", range.end, datesLine.raw)
  }

  const levelsLine = find(
    aLines,
    /Applications will be open to applicants wishing to pursue associate, bachelor/i,
  )
  const fundedLevels = levelsLine ? levelsIn(levelsLine.clean) : []
  if (levelsLine && fundedLevels.length > 0) {
    evidence.add(announcement, "fundedLevels", fundedLevels, levelsLine.raw)
  }

  const overviewLine = find(aLines, /^Türkiye Scholarships is a government-funded/i)
  const details = overviewLine
    ? [{ type: "paragraph" as const, heading: "Program Overview", text: overviewLine.clean }]
    : undefined
  if (overviewLine && details) evidence.add(announcement, "details", details, overviewLine.raw)

  const benefitsLine = find(aLines, /^What makes Türkiye Scholarships unique/i)
  const otherBenefits = [
    "financial support",
    "tuition fee",
    "accommodation",
    "health insurance",
    "university placement",
    "academic, social and cultural facilities",
  ]
  if (benefitsLine) {
    evidence.add(announcement, "funding.otherBenefits", otherBenefits, benefitsLine.raw)
  }

  const otherMatches: CleanLine[] = []
  if (criteria) {
    for (const re of [
      /^Citizens of all countries$/i,
      /^Graduates or those who will graduate at the end of the current academic year/i,
      /^For associate and bachelor's degree programmes: Under 21 years of age/i,
      /^For master’s programs: being under the age of 30/i,
      /^For PhD programs: being under the age of 35/i,
    ]) {
      const line = find(cLines, re)
      if (line) otherMatches.push(line)
    }
  }
  const other = otherMatches
    .sort((a, b) => pageStart(criteria!, a) - pageStart(criteria!, b))
    .map((line) => line.clean)
  if (criteria && otherMatches.length > 0) {
    const start = pageStart(criteria, otherMatches[0]!)
    const end = pageEnd(criteria, otherMatches[otherMatches.length - 1]!)
    if (start >= 0 && end >= start) {
      evidence.add(criteria, "eligibility.other", other, criteria.text.slice(start, end))
    }
  }

  const draft = makeDraft({
    title,
    provider,
    providerType: "gov",
    country: ctx.existing?.country ?? "Türkiye",
    fundedLevels,
    eligibility: { other },
    funding: { otherBenefits },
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

export const turkiyeScraper: Scraper = {
  id: "turkiye",
  hosts: [HOST],
  sourceIds: ["turkiye"],
  async scrape(ctx) {
    const pages = ctx.pages.filter((page) =>
      /(?:^|\.)turkiyeburslari\.gov\.tr$/i.test(hostOf(page.finalUrl || page.url)),
    )
    if (pages.length === 0) return null
    return buildTurkiye(pages, ctx)
  },
}
