// Swedish Institute Scholarship for Global Professionals (si.se). The page
// states the 34 eligible countries, the four study fields, the full award
// package and the 2027 key dates. Pakistan is not in the eligible list, and
// the scraper keeps the list exactly as the page gives it.
import type { Observation } from "../agent/types"
import { Evidence } from "./evidence"
import { makeDraft, type ScrapeContext, type ScrapeResult, type Scraper } from "./types"
import { cleanLines, hostOf, parseDateIn, parseDateRangeIn, type CleanLine } from "./text"

const HOST = "si.se"

function buildSi(page: Observation, ctx: ScrapeContext): ScrapeResult | null {
  const lines = cleanLines(page.text)
  const levelLine = lines.find((line) => /^Level:\s*Master$/i.test(line.clean))
  if (!levelLine) return null

  const evidence = new Evidence([page])
  const title =
    ctx.existing?.title?.trim() || ctx.seed.title.trim() || "SI Scholarship for Global Professionals"
  const provider =
    ctx.existing?.provider?.trim() ||
    ctx.seed.provider.trim() ||
    "Swedish Institute (SI), Government of Sweden"

  const fundedLevels = ["master"]
  evidence.add(page, "fundedLevels", fundedLevels, levelLine.raw)

  const countriesLine = lines.find((line) =>
    /^Armenia, Azerbaijan, Bangladesh, Belarus/i.test(line.clean),
  )
  const nationalities = countriesLine
    ? countriesLine.clean
        .replace(/\*/g, "")
        .split(",")
        .map((name) => name.trim())
        .filter((name) => name.length > 0)
    : []
  if (countriesLine && nationalities.length > 0) {
    evidence.add(page, "eligibility.nationalities", nationalities, countriesLine.raw)
  }

  const fieldNames = ["Governance", "Public Health", "Entrepreneurship and Innovation", "STEM"]
  const fieldLines = fieldNames
    .map((name) => lines.find((line) => line.clean === name || line.clean.startsWith(`${name} (`)))
    .filter((line): line is CleanLine => line !== undefined)
  if (fieldLines.length === fieldNames.length) {
    const quote = fieldLines.map((line) => line.raw).join("\n")
    evidence.add(page, "fields", fieldNames, quote)
  }

  const eligibilityStart = lines.findIndex((line) =>
    /In order to apply you must:$/i.test(line.clean),
  )
  const other: string[] = []
  if (eligibilityStart >= 0) {
    const items: CleanLine[] = []
    for (let i = eligibilityStart + 1; i < lines.length; i += 1) {
      const line = lines[i]!
      if (/^Key dates:$/i.test(line.clean)) break
      items.push(line)
    }
    if (items.length > 0) {
      other.push(...items.map((line) => line.clean))
      evidence.add(
        page,
        "eligibility.other",
        other,
        items.map((line) => line.raw).join("\n"),
      )
    }
  }

  const fullyFundedLine = lines.find((line) => /competitive fully-funded scholarship that includes:/i.test(line.clean))
  if (fullyFundedLine) evidence.add(page, "funding.type", "fully-funded", fullyFundedLine.raw)

  const benefitLines = [
    "Full tuition fee coverage",
    "A monthly allowance of SEK 12,000",
    "A travel grant of SEK 15,000",
    "Membership in the SI Network for Global Professionals",
  ]
  const benefitAnchors = [
    lines.find((line) => /^Full tuition fee coverage/i.test(line.clean)),
    lines.find((line) => /^A monthly allowance of SEK 12,000/i.test(line.clean)),
    lines.find((line) => /^A travel grant of SEK 15,000/i.test(line.clean)),
    lines.find((line) => /^Membership in the SI Network for Global Professionals/i.test(line.clean)),
  ].filter((line): line is CleanLine => line !== undefined)
  if (benefitAnchors.length === benefitLines.length) {
    const quote = benefitAnchors.map((line) => line.raw).join("\n")
    const exactBenefits = benefitAnchors.map((line) => line.clean)
    evidence.add(page, "funding.otherBenefits", exactBenefits, quote)
  }
  const monthlyLine = benefitAnchors[1]
  if (monthlyLine) {
    evidence.add(page, "funding.monthlyStipend", 12000, monthlyLine.raw)
    evidence.add(page, "funding.currency", "SEK", monthlyLine.raw)
  }

  const overviewLine = lines.find((line) =>
    /The SI Scholarship for Global Professionals offers you the opportunity/i.test(line.clean),
  )
  const details = overviewLine
    ? [{ type: "paragraph" as const, heading: "Overview", text: overviewLine.clean }]
    : undefined
  if (overviewLine && details) evidence.add(page, "details", details, overviewLine.raw)

  const labelLine = lines.find((line) => /academic year 2027\/2028/i.test(line.clean))
  const label = "2027/2028"
  if (labelLine) evidence.add(page, "cycles[0].label", label, labelLine.raw)

  const rangeLine =
    lines.find((line) => /^8 Feb 2027 - 24 Feb 2027$/i.test(line.clean)) ??
    lines.find((line) => /^8-24 February 2027:/i.test(line.clean))
  const range = rangeLine ? parseDateRangeIn(rangeLine.clean) : { start: null, end: null }
  if (rangeLine && range.start) evidence.add(page, "cycles[0].dates.opens", range.start, rangeLine.raw)
  if (rangeLine && range.end) evidence.add(page, "cycles[0].dates.deadline", range.end, rangeLine.raw)

  const resultsLine = lines.find((line) => /^22 April 2027: SI Scholarship announcement\./i.test(line.clean))
  const results = resultsLine ? parseDateIn(resultsLine.clean) : null
  if (resultsLine && results) {
    evidence.add(page, "cycles[0].dates.resultsDate", results, resultsLine.raw)
  }

  const draft = makeDraft({
    title,
    provider,
    providerType: "gov",
    country: ctx.existing?.country ?? "Sweden",
    fundedLevels,
    fields: fieldLines.length === fieldNames.length ? fieldNames : [],
    eligibility: { nationalities, other },
    funding: {
      type: "fully-funded",
      monthlyStipend: monthlyLine ? 12000 : null,
      currency: monthlyLine ? "SEK" : null,
      otherBenefits: benefitAnchors.map((line) => line.clean),
    },
    details,
    cycles: [
      {
        label,
        status: null,
        dates: {
          opens: range.start,
          deadline: range.end,
          resultsDate: results,
          studyStart: null,
        },
        apply: { url: null, portalName: null, fee: null },
      },
    ],
  })
  return { draft, support: evidence.list() }
}

export const siScraper: Scraper = {
  id: "si",
  hosts: [HOST],
  sourceIds: ["swedish-institute-scholarships-global-professionals"],
  async scrape(ctx) {
    const page = ctx.pages.find((candidate) =>
      /(?:^|\.)si\.se$/i.test(hostOf(candidate.finalUrl || candidate.url)),
    )
    if (!page) return null
    return buildSi(page, ctx)
  },
}
