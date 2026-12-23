// Habib University student finance page (habib.edu.pk/admissions/student-finance/).
// The page describes the undergraduate scholarships, grants, student loans and
// how to apply through the e-application. It states no cycle deadline or URL.
import type { Observation } from "../agent/types"
import { Evidence } from "./evidence"
import { makeDraft, type ScrapeContext, type ScrapeResult, type Scraper } from "./types"

const HOST = "habib.edu.pk"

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

function buildHabib(page: Observation, ctx: ScrapeContext): ScrapeResult | null {
  const lines: ContentLine[] = []
  for (const raw of page.text.split("\n")) {
    const clean = cleanLine(raw)
    if (clean.length > 0) lines.push({ raw: raw.trim(), clean })
  }
  const marker = lines.find((line) =>
    /The Office of Scholarships and Financial Aid at Habib University offers diverse solutions/i.test(
      line.clean,
    ),
  )
  if (!marker) return null
  if (!lines.some((line) => /Habib University Admissions 2027/i.test(line.clean))) return null

  const find = (re: RegExp): ContentLine | null =>
    lines.find((line) => re.test(line.clean)) ?? null
  const evidence = new Evidence([page])

  const title =
    ctx.existing?.title?.trim() || ctx.seed.title.trim() || "Habib University Undergraduate Scholarships"
  const provider = ctx.existing?.provider?.trim() || ctx.seed.provider.trim() || "Habib University"

  const degreeLine = find(/undergraduate degree program/i)
  const fundedLevels = degreeLine ? ["bachelor"] : []
  if (degreeLine) evidence.add(page, "fundedLevels", fundedLevels, degreeLine.raw)

  const meritLine = find(/Entrance scholarships are granted between 20% & 100%/i)
  if (meritLine) evidence.add(page, "funding.type", "partial", meritLine.raw)

  const tuitionLine = find(/100% scholarships available, on tuition/i)
  if (tuitionLine) evidence.add(page, "funding.tuitionCovered", true, tuitionLine.raw)

  const grantsLine = find(/offers generous grants and facilitation to acquire student loans/i)
  const semesterLine = find(/High Academic Achievement Scholarship and the High Academic Leap Scholarship/i)
  const otherBenefits = [
    "Financial aid grants",
    "Facilitation to acquire student loans",
    "High Academic Achievement Scholarship",
    "High Academic Leap Scholarship",
  ]
  if (grantsLine) evidence.add(page, "funding.otherBenefits", otherBenefits, grantsLine.raw)
  if (semesterLine) evidence.add(page, "funding.otherBenefits", otherBenefits, semesterLine.raw)

  const admissionLine = find(/only awarded at the time of Admission and cannot be awarded after/i)
  const renewalLine = find(/automatically renewed each semester up to a total of four years/i)
  const other = [
    "Scholarships are awarded at the time of admission",
    "Scholarships are renewed each semester up to four years",
  ]
  if (admissionLine) evidence.add(page, "eligibility.other", other, admissionLine.raw)
  if (renewalLine) evidence.add(page, "eligibility.other", other, renewalLine.raw)

  const applyLine = find(/access the scholarship application by logging into their e-application/i)
  const steps = applyLine
    ? ["Log in to your e-application to access the scholarship application"]
    : []
  if (applyLine && steps.length > 0) evidence.add(page, "guide.steps", steps, applyLine.raw)

  const draft = makeDraft({
    title,
    provider,
    providerType: "university",
    country: "Pakistan",
    fundedLevels,
    eligibility: { other },
    funding: {
      type: meritLine ? "partial" : "unknown",
      tuitionCovered: tuitionLine ? true : null,
      otherBenefits: grantsLine || semesterLine ? otherBenefits : [],
    },
    guide: { steps },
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

export const habibScraper: Scraper = {
  id: "habib",
  hosts: [HOST],
  async scrape(ctx) {
    const page = ctx.pages.find((candidate) => {
      const host = hostOf(candidate.finalUrl || candidate.url)
      return /(?:^|\.)habib\.edu\.pk$/i.test(host)
    })
    if (!page) return null
    return buildHabib(page, ctx)
  },
}
