// Punjab Honhaar Scholarship portal (honhaarscholarship.punjabhec.gov.pk).
// The page states the Phase-IV eligibility, 100% tuition coverage, the
// November 9 2026 deadline and that the portal is closed.
import type { Observation } from "../agent/types"
import { Evidence } from "./evidence"
import { makeDraft, type ScrapeContext, type ScrapeResult, type Scraper } from "./types"
import { parseDateIn } from "./text"

const HOST = "punjabhec.gov.pk"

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
    return new URL(url).hostname
  } catch {
    return ""
  }
}

function buildHonhaar(page: Observation, ctx: ScrapeContext): ScrapeResult | null {
  const lines: ContentLine[] = []
  for (const raw of page.text.split("\n")) {
    const clean = cleanLine(raw)
    if (clean.length > 0) lines.push({ raw: raw.trim(), clean })
  }
  if (!lines.some((line) => /^CM Punjab Honhaar Scholarship Program$/i.test(line.clean))) return null
  if (!lines.some((line) => /^Undergraduate Scholarship Program$/i.test(line.clean))) return null

  const find = (re: RegExp): ContentLine | null =>
    lines.find((line) => re.test(line.clean)) ?? null
  const evidence = new Evidence([page])

  const title =
    ctx.existing?.title?.trim() || ctx.seed.title.trim() || "CM Punjab Honhaar Scholarship Program"
  const provider =
    ctx.existing?.provider?.trim() || ctx.seed.provider.trim() || "Punjab Higher Education Commission"

  const undergrad = find(/^Undergraduate Scholarship Program$/i)
  const fundedLevels = undergrad ? ["bachelor"] : []
  if (undergrad) evidence.add(page, "fundedLevels", fundedLevels, undergrad.raw)

  const marks = find(/^Minimum FSc\. \/ Intermediate marks$/i)
  const applicantStages = marks ? ["intermediate"] : []
  if (marks) evidence.add(page, "applicantStages", applicantStages, marks.raw)

  const other: string[] = []
  const domicile = find(/^Have domicile of Punjab province$/i)
  if (domicile) {
    other.push("Have domicile of Punjab province")
    evidence.add(page, "eligibility.other", other, domicile.raw)
  }
  const income = find(/Monthly Family income of the applicant must be less than Rs\. 350,000/i)
  if (income) {
    other.push(
      "Monthly family income must be less than Rs. 350,000 for public sector HEIs and Rs. 500,000 for federal/private sector HEIs",
    )
    evidence.add(page, "eligibility.other", other, income.raw)
  }
  const enrolled = find(/must be enrolled in the 1st semester\/year of Selected Disciplines/i)
  if (enrolled) {
    other.push("Must be enrolled in the 1st semester/year of selected disciplines in 2026")
    evidence.add(page, "eligibility.other", other, enrolled.raw)
  }

  const tuition = find(/100% tuition fee coverage/i)
  if (tuition) {
    evidence.add(page, "funding.type", "tuition", tuition.raw)
    evidence.add(page, "funding.tuitionCovered", true, tuition.raw)
  }

  const phase = find(/What is the last date to apply for Phase-IV\?/i)
  const label = phase ? "Phase-IV" : null
  if (phase && label) evidence.add(page, "cycles[0].label", label, phase.raw)

  const deadlineLine = find(/The last date for submission of online applications is/i)
  const deadline = deadlineLine ? parseDateIn(deadlineLine.clean) : null
  if (deadline && deadlineLine) {
    evidence.add(page, "cycles[0].dates.deadline", deadline, deadlineLine.raw)
  }

  const closedLine = find(/^Portal Closed$/i)
  const status = closedLine ? "closed" : null
  if (status && closedLine) evidence.add(page, "cycles[0].status", status, closedLine.raw)

  const draft = makeDraft({
    title,
    provider,
    providerType: "gov",
    country: "Pakistan",
    fundedLevels,
    applicantStages,
    eligibility: { other },
    funding: {
      type: tuition ? "tuition" : "unknown",
      tuitionCovered: tuition ? true : null,
    },
    cycles: [
      {
        label,
        status,
        dates: { opens: null, deadline, resultsDate: null, studyStart: null },
        apply: { url: null, portalName: null, fee: null },
      },
    ],
  })
  return { draft, support: evidence.list() }
}

export const punjabHecScraper: Scraper = {
  id: "punjab-hec",
  hosts: [HOST],
  async scrape(ctx) {
    const page = ctx.pages.find((candidate) => {
      const host = hostOf(candidate.finalUrl || candidate.url)
      return /(?:^|\.)punjabhec\.gov\.pk$/i.test(host)
    })
    if (!page) return null
    return buildHonhaar(page, ctx)
  },
}
