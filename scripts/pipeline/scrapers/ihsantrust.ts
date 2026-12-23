// Ihsan Trust home page (ihsantrust.org). The page's "What we do" section
// states the interest-free educational loan for students of universities and
// professional bodies in Pakistan. No deadline or application URL is given.
import type { Observation } from "../agent/types"
import { Evidence } from "./evidence"
import { makeDraft, type ScrapeContext, type ScrapeResult, type Scraper } from "./types"

const HOST = "ihsantrust.org"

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

function buildIhsanTrust(page: Observation, ctx: ScrapeContext): ScrapeResult | null {
  const lines: ContentLine[] = []
  for (const raw of page.text.split("\n")) {
    const clean = cleanLine(raw)
    if (clean.length > 0) lines.push({ raw: raw.trim(), clean })
  }
  const loan = lines.find((line) =>
    /Assisting the needy and deserving students of universities and professional bodies of Pakistan through interest free educational loan/i.test(
      line.clean,
    ),
  )
  if (!loan) return null
  if (!lines.some((line) => /Ihsan Trust aims to create a positive change/i.test(line.clean))) return null

  const evidence = new Evidence([page])
  const title =
    ctx.existing?.title?.trim() || ctx.seed.title.trim() || "Ihsan Trust Qarz-e-Hasna"
  const provider = ctx.existing?.provider?.trim() || ctx.seed.provider.trim() || "Ihsan Trust"

  const other = [
    "Needy and deserving students",
    "Students enrolled in universities and professional bodies of Pakistan",
  ]
  evidence.add(page, "eligibility.other", other, loan.raw)
  evidence.add(page, "funding.otherBenefits", ["Interest-free educational loan"], loan.raw)

  const draft = makeDraft({
    title,
    provider,
    providerType: "org",
    country: "Pakistan",
    eligibility: { other },
    funding: { otherBenefits: ["Interest-free educational loan"] },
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

export const ihsanTrustScraper: Scraper = {
  id: "ihsan-trust",
  hosts: [HOST],
  async scrape(ctx) {
    const page = ctx.pages.find((candidate) => {
      const host = hostOf(candidate.finalUrl || candidate.url)
      return /(?:^|\.)ihsantrust\.org$/i.test(host)
    })
    if (!page) return null
    return buildIhsanTrust(page, ctx)
  },
}
