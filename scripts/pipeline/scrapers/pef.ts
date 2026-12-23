// Professional Education Foundation home page (thepef.com). The FAQ states the
// HSc 65% academic requirement and the PKR 75,000 monthly family income limit;
// the selection section describes the five stages and the tuition credit.
import type { Observation } from "../agent/types"
import { Evidence } from "./evidence"
import { makeDraft, type ScrapeContext, type ScrapeResult, type Scraper } from "./types"

const HOST = "thepef.com"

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

function buildPef(page: Observation, ctx: ScrapeContext): ScrapeResult | null {
  const lines: ContentLine[] = []
  for (const raw of page.text.split("\n")) {
    const clean = cleanLine(raw)
    if (clean.length > 0) lines.push({ raw: raw.trim(), clean })
  }
  if (!lines.some((line) => /Professional Education Foundation \(PEF\) is a nonprofit dedicated to a single objective/i.test(line.clean))) {
    return null
  }
  const academic = lines.find((line) => /You must have at least 65% in HSc \(Intermediate\)/i.test(line.clean))
  if (!academic) return null

  const find = (re: RegExp): ContentLine | null =>
    lines.find((line) => re.test(line.clean)) ?? null
  const evidence = new Evidence([page])

  const title =
    ctx.existing?.title?.trim() || ctx.seed.title.trim() || "Professional Education Foundation (PEF) Scholarship"
  const provider =
    ctx.existing?.provider?.trim() || ctx.seed.provider.trim() || "Professional Education Foundation (PEF)"

  const applicantStages = ["intermediate"]
  evidence.add(page, "applicantStages", applicantStages, academic.raw)
  evidence.add(page, "eligibility.minMarks", "65%", academic.raw)

  const income = find(/total monthly family income must be PKR 75,000 or less/i)
  const other = income ? ["Total monthly family income must be PKR 75,000 or less"] : []
  if (income && other.length > 0) evidence.add(page, "eligibility.other", other, income.raw)

  const credit = find(/The student receives a tuition credit, not cash/i)
  if (credit) {
    evidence.add(page, "funding.type", "tuition", credit.raw)
    evidence.add(page, "funding.tuitionCovered", true, credit.raw)
  }

  const stageNames = [
    "Institutional Admission",
    "Financial Verification",
    "Committee Review",
    "Direct Allocation",
    "Progress Monitoring",
  ]
  const steps: string[] = []
  for (const name of stageNames) {
    const line = find(new RegExp(`^${name}$`, "i"))
    if (!line) continue
    steps.push(name)
    evidence.add(page, "guide.steps", steps, line.raw)
  }

  const draft = makeDraft({
    title,
    provider,
    providerType: "foundation",
    country: "Pakistan",
    applicantStages,
    eligibility: { minMarks: "65%", other },
    funding: {
      type: credit ? "tuition" : "unknown",
      tuitionCovered: credit ? true : null,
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

export const pefScraper: Scraper = {
  id: "pef",
  hosts: [HOST],
  async scrape(ctx) {
    const page = ctx.pages.find((candidate) => {
      const host = hostOf(candidate.finalUrl || candidate.url)
      return /(?:^|\.)thepef\.com$/i.test(host)
    })
    if (!page) return null
    return buildPef(page, ctx)
  },
}
