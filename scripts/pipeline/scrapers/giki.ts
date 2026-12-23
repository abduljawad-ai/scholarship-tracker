// GIKI undergraduate scholarships page
// (giki.edu.pk/admissions/admissions-undergraduates/scholarships-fa/). The page
// lists the scholarship table for academic year 2025-26 and describes the
// interest-free financial assistance loan. No deadline or application URL.
import type { Observation } from "../agent/types"
import { Evidence } from "./evidence"
import { makeDraft, type ScrapeContext, type ScrapeResult, type Scraper } from "./types"

const HOST = "giki.edu.pk"

interface ContentLine {
  raw: string
  clean: string
}

function cleanLine(raw: string): string {
  return raw
    .replace(/[\u200B\uFEFF]/g, "")
    .replace(/\s+/g, " ")
    .trim()
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase()
  } catch {
    return ""
  }
}

function buildGiki(page: Observation, ctx: ScrapeContext): ScrapeResult | null {
  const lines: ContentLine[] = []
  for (const raw of page.text.split("\n")) {
    const clean = cleanLine(raw)
    if (clean.length > 0) lines.push({ raw: raw.trim(), clean })
  }
  const heading = lines.find((line) => /^Scholarships and Financial Assistance \(Undergraduate\)\*$/i.test(line.clean))
  if (!heading) return null
  const yearLine = lines.find((line) =>
    /available for those to be admitted in the academic year 2025-26/i.test(line.clean),
  )
  if (!yearLine) return null

  const find = (re: RegExp): ContentLine | null =>
    lines.find((line) => re.test(line.clean)) ?? null
  const evidence = new Evidence([page])

  const title =
    ctx.existing?.title?.trim() || ctx.seed.title.trim() || "GIKI Undergraduate Scholarships and Financial Assistance"
  const provider =
    ctx.existing?.provider?.trim() ||
    ctx.seed.provider.trim() ||
    "Ghulam Ishaq Khan Institute of Engineering Sciences and Technology"

  const undergrad = find(/^Undergraduate Scholarships$/i)
  const fundedLevels = undergrad ? ["bachelor"] : []
  if (undergrad) evidence.add(page, "fundedLevels", fundedLevels, undergrad.raw)

  const intermediate = find(/Intermediate Annual Examination/i)
  const applicantStages = intermediate ? ["intermediate"] : []
  if (intermediate) evidence.add(page, "applicantStages", applicantStages, intermediate.raw)

  const labelLine = find(/academic year 2025-26/i)
  const labelMatch = labelLine?.clean.match(/academic year (\d{4}-\d{2})/i)
  const label = labelMatch ? labelMatch[1]! : null
  if (label && labelLine) evidence.add(page, "cycles[0].label", label, labelLine.raw)

  const loanLine = find(/interest fee loan/i)
  const seatsLine = find(/about 40-50 students get benefit of financial assistance/i)
  const otherBenefits = ["Fully Funded", "Partial", "Interest-free loan"]
  if (loanLine) {
    evidence.add(page, "funding.otherBenefits", otherBenefits, loanLine.raw)
    evidence.add(page, "funding.type", "partial", loanLine.raw)
  }

  const other = [
    "Scholarship availability, criteria, and seat allocations are subject to sponsor confirmation each academic year",
    "Continuation of scholarships is dependent on satisfactory academic performance",
  ]
  const subjectLine = find(/subject to sponsor confirmation each academic year/i)
  const continuationLine = find(/Continuation of scholarships is dependent on satisfactory academic performance/i)
  if (subjectLine) evidence.add(page, "eligibility.other", other, subjectLine.raw)
  if (continuationLine) evidence.add(page, "eligibility.other", other, continuationLine.raw)

  const draft = makeDraft({
    title,
    provider,
    providerType: "university",
    country: "Pakistan",
    fundedLevels,
    applicantStages,
    eligibility: { other },
    funding: {
      type: loanLine ? "partial" : "unknown",
      otherBenefits: loanLine ? otherBenefits : [],
    },
    cycles: [
      {
        label,
        status: null,
        dates: { opens: null, deadline: null, resultsDate: null, studyStart: null },
        apply: { url: null, portalName: null, fee: null },
      },
    ],
  })
  return { draft, support: evidence.list() }
}

export const gikiScraper: Scraper = {
  id: "giki",
  hosts: [HOST],
  async scrape(ctx) {
    const page = ctx.pages.find((candidate) => {
      const host = hostOf(candidate.finalUrl || candidate.url)
      return /(?:^|\.)giki\.edu\.pk$/i.test(host)
    })
    if (!page) return null
    return buildGiki(page, ctx)
  },
}
