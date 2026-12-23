// Aga Khan University financial assistance page (aku.edu admissions, Pakistan).
// The page states the needs-sensitive programme, the grant and interest-free
// loan mix, and the 5% annual administrative charge. No dates or apply URL.
import type { Observation } from "../agent/types"
import { Evidence } from "./evidence"
import { makeDraft, type ScrapeContext, type ScrapeResult, type Scraper } from "./types"

const HOST = "aku.edu"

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

function buildAku(page: Observation, ctx: ScrapeContext): ScrapeResult | null {
  const lines: ContentLine[] = []
  for (const raw of page.text.split("\n")) {
    const clean = cleanLine(raw)
    if (clean.length > 0) lines.push({ raw: raw.trim(), clean })
  }
  if (!lines.some((line) => /Financial Assistance, Pakistan/i.test(line.clean))) return null
  const marker = lines.find((line) => /AKU charges fees for all of its programmes/i.test(line.clean))
  if (!marker) return null

  const find = (re: RegExp): ContentLine | null =>
    lines.find((line) => re.test(line.clean)) ?? null
  const evidence = new Evidence([page])

  const title =
    ctx.existing?.title?.trim() || ctx.seed.title.trim() || "Aga Khan University Financial Assistance"
  const provider = ctx.existing?.provider?.trim() || ctx.seed.provider.trim() || "Aga Khan University"

  const mixLine = find(/combination of grant-in-aid and student loan/i)
  const otherBenefits = [
    "Grant-in-aid",
    "Interest-free student loan with 5% annual administrative charge",
  ]
  if (mixLine) {
    evidence.add(page, "funding.type", "partial", mixLine.raw)
    evidence.add(page, "funding.otherBenefits", otherBenefits, mixLine.raw)
  }

  const supportLine = find(/extends financial support.*not able to pay tuition and other fees/i)
  const needLine = find(/offered on the basis of demonstrated need/i)
  const other = [
    "Selected students unable to pay tuition and other fees",
    "Financial assistance is offered on the basis of demonstrated need",
  ]
  if (supportLine) evidence.add(page, "eligibility.other", other, supportLine.raw)
  if (needLine) evidence.add(page, "eligibility.other", other, needLine.raw)

  const draft = makeDraft({
    title,
    provider,
    providerType: "university",
    country: "Pakistan",
    eligibility: { other },
    funding: {
      type: mixLine ? "partial" : "unknown",
      otherBenefits: mixLine ? otherBenefits : [],
    },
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

export const akuScraper: Scraper = {
  id: "aku",
  hosts: [HOST],
  async scrape(ctx) {
    const page = ctx.pages.find((candidate) => {
      const host = hostOf(candidate.finalUrl || candidate.url)
      return /(?:^|\.)aku\.edu$/i.test(host)
    })
    if (!page) return null
    return buildAku(page, ctx)
  },
}
