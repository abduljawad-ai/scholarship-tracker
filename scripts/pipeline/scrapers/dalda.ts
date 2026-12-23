// Dalda Foundation Trust home page (daldafoundation.pk). The page states the
// annual application process (15 July to 30 October) without a year, and that
// it supports students facing economic challenges. No deadline year is stated.
import type { Observation } from "../agent/types"
import { Evidence } from "./evidence"
import { makeDraft, type ScrapeContext, type ScrapeResult, type Scraper } from "./types"

const HOST = "daldafoundation.pk"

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

function buildDalda(page: Observation, ctx: ScrapeContext): ScrapeResult | null {
  const lines: ContentLine[] = []
  for (const raw of page.text.split("\n")) {
    const clean = cleanLine(raw)
    if (clean.length > 0) lines.push({ raw: raw.trim(), clean })
  }
  if (!lines.some((line) => /Dalda Foundation Trust \(DFT\) is an independent, non-profit organization/i.test(line.clean))) {
    return null
  }
  if (!lines.some((line) => /^Process to Apply$/i.test(line.clean))) return null

  const find = (re: RegExp): ContentLine | null =>
    lines.find((line) => re.test(line.clean)) ?? null
  const evidence = new Evidence([page])

  const title =
    ctx.existing?.title?.trim() || ctx.seed.title.trim() || "Dalda Foundation Trust Scholarship"
  const provider = ctx.existing?.provider?.trim() || ctx.seed.provider.trim() || "Dalda Foundation Trust"

  const annualLine = find(/It is an annual process beginning from 15th July to 30th October/i)
  const label = annualLine ? "Annual" : null
  if (annualLine && label) evidence.add(page, "cycles[0].label", label, annualLine.raw)

  const needLine = find(/students faced with economic challenges in their educational pursuits/i)
  const other = needLine ? ["Students faced with economic challenges"] : []
  if (needLine && other.length > 0) evidence.add(page, "eligibility.other", other, needLine.raw)

  const draft = makeDraft({
    title,
    provider,
    providerType: "foundation",
    country: "Pakistan",
    eligibility: { other },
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

export const daldaScraper: Scraper = {
  id: "dalda",
  hosts: [HOST],
  async scrape(ctx) {
    const page = ctx.pages.find((candidate) => {
      const host = hostOf(candidate.finalUrl || candidate.url)
      return /(?:^|\.)daldafoundation\.pk$/i.test(host)
    })
    if (!page) return null
    return buildDalda(page, ctx)
  },
}
