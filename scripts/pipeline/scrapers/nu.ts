// FAST-NUCES scholarship page (nu.edu.pk/Admissions/Scholarship). The page
// lists internal sponsorships (merit scholarships, interest-free study loans)
// and external sponsorships, plus the loan repayment terms. No deadline or
// application URL is stated.
import type { Observation } from "../agent/types"
import { Evidence } from "./evidence"
import { makeDraft, type ScrapeContext, type ScrapeResult, type Scraper } from "./types"

const HOST = "nu.edu.pk"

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

function buildNu(page: Observation, ctx: ScrapeContext): ScrapeResult | null {
  const lines: ContentLine[] = []
  for (const raw of page.text.split("\n")) {
    const clean = cleanLine(raw)
    if (clean.length > 0) lines.push({ raw: raw.trim(), clean })
  }
  const internal = lines.find((line) => /^A\. Internal Sponsorships$/i.test(line.clean))
  if (!internal) return null
  const merit = lines.find((line) =>
    /^Merit scholarship is awarded to the Top Three position holders/i.test(line.clean),
  )
  if (!merit) return null

  const find = (re: RegExp): ContentLine | null =>
    lines.find((line) => re.test(line.clean)) ?? null
  const evidence = new Evidence([page])

  const title =
    ctx.existing?.title?.trim() || ctx.seed.title.trim() || "FAST-NUCES Financial Assistance and Scholarships"
  const provider =
    ctx.existing?.provider?.trim() ||
    ctx.seed.provider.trim() ||
    "National University of Computer and Emerging Sciences (FAST-NUCES)"

  // The rules section states the maximum semesters for each degree level.
  const bachelors = find(/^Bachelors: 8 semesters$/i)
  const masters = find(/^Masters: 4 semesters$/i)
  const phd = find(/^PhD: 6 semesters$/i)
  const fundedLevels: string[] = []
  if (bachelors) fundedLevels.push("bachelor")
  if (masters) fundedLevels.push("master")
  if (phd) fundedLevels.push("phd")
  if (bachelors) {
    const quote = [bachelors, masters, phd]
      .filter((line): line is ContentLine => line !== null)
      .map((line) => line.raw)
      .join("\n")
    evidence.add(page, "fundedLevels", fundedLevels, quote)
  }

  const tuitionLine = find(/^It shall be limited to tuition fee only\.$/i)
  if (tuitionLine) {
    evidence.add(page, "funding.type", "tuition", tuitionLine.raw)
    evidence.add(page, "funding.tuitionCovered", true, tuitionLine.raw)
  }

  const loanLine = find(/arranges financial assistance in the form of interest-free study loans/i)
  const prizeLine = find(/University awards certificates and cash prizes/i)
  const otherBenefits = ["Interest-free study loans", "Cash prizes for top position holders"]
  if (loanLine) evidence.add(page, "funding.otherBenefits", otherBenefits, loanLine.raw)
  if (prizeLine) evidence.add(page, "funding.otherBenefits", otherBenefits, prizeLine.raw)

  const gpaLine = find(/Continuation of merit scholarship is subject to maintaining semester GPA of 3\.0/i)
  const other = [
    "Merit scholarships require maintaining a semester GPA of 3.0 or higher",
    "Study loans are for bright indigent students",
  ]
  if (gpaLine) evidence.add(page, "eligibility.other", other, gpaLine.raw)
  if (loanLine) evidence.add(page, "eligibility.other", other, loanLine.raw)

  const repaymentLine = find(/The repayment of loan starts three months after graduation/i)
  const tips = repaymentLine
    ? ["Loan repayment starts three months after graduation or employment and must be repaid within four years"]
    : []
  if (repaymentLine) evidence.add(page, "guide.tips", tips, repaymentLine.raw)

  const draft = makeDraft({
    title,
    provider,
    providerType: "university",
    country: "Pakistan",
    fundedLevels,
    eligibility: { other },
    funding: {
      type: tuitionLine ? "tuition" : "unknown",
      tuitionCovered: tuitionLine ? true : null,
      otherBenefits: loanLine || prizeLine ? otherBenefits : [],
    },
    guide: { tips },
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

export const nuScraper: Scraper = {
  id: "nu",
  hosts: [HOST],
  async scrape(ctx) {
    const page = ctx.pages.find((candidate) => {
      const host = hostOf(candidate.finalUrl || candidate.url)
      return /(?:^|\.)nu\.edu\.pk$/i.test(host)
    })
    if (!page) return null
    return buildNu(page, ctx)
  },
}
