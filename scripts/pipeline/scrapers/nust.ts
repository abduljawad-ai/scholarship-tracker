// NUST scholarships page (nust.edu.pk/admissions/scholarships/). The page
// introduces the need-based and merit-based scholarships and then lists links
// to each scheme. It states no deadline or application URL.
import type { Observation } from "../agent/types"
import { Evidence } from "./evidence"
import { makeDraft, type ScrapeContext, type ScrapeResult, type Scraper } from "./types"

const HOST = "nust.edu.pk"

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

function buildNust(page: Observation, ctx: ScrapeContext): ScrapeResult | null {
  const lines: ContentLine[] = []
  for (const raw of page.text.split("\n")) {
    const clean = cleanLine(raw)
    if (clean.length > 0) lines.push({ raw: raw.trim(), clean })
  }
  const intro = lines.find((line) =>
    /NUST not only attracts students from across all strata of society/i.test(line.clean),
  )
  if (!intro) return null
  if (!lines.some((line) => /need-based scholarship programme is one of the most robust/i.test(line.clean))) {
    return null
  }

  const find = (re: RegExp): ContentLine | null =>
    lines.find((line) => re.test(line.clean)) ?? null
  const evidence = new Evidence([page])

  const title =
    ctx.existing?.title?.trim() || ctx.seed.title.trim() || "NUST Need-Based Scholarship"
  const provider =
    ctx.existing?.provider?.trim() || ctx.seed.provider.trim() || "National University of Sciences and Technology (NUST)"

  const otherBenefits = ["Need-based scholarships", "Merit-based scholarships"]
  evidence.add(page, "funding.otherBenefits", otherBenefits, intro.raw)

  const other = [
    "Students from underprivileged backgrounds",
    "Students excelling in their degree programmes",
  ]
  const needLine = find(/students from underprivileged backgrounds are not turned away/i)
  const meritLine = find(/students excelling in their respective degree programmes also get merit-based scholarships/i)
  if (needLine) evidence.add(page, "eligibility.other", other, needLine.raw)
  if (meritLine) evidence.add(page, "eligibility.other", other, meritLine.raw)

  const draft = makeDraft({
    title,
    provider,
    providerType: "university",
    country: "Pakistan",
    eligibility: { other },
    funding: { otherBenefits },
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

export const nustScraper: Scraper = {
  id: "nust",
  hosts: [HOST],
  async scrape(ctx) {
    const page = ctx.pages.find((candidate) => {
      const host = hostOf(candidate.finalUrl || candidate.url)
      return /(?:^|\.)nust\.edu\.pk$/i.test(host)
    })
    if (!page) return null
    return buildNust(page, ctx)
  },
}
