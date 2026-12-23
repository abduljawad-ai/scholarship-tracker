// Banting Postdoctoral Fellowships (fellowships-bourses.gc.ca). The page states
// that the programme is no longer accepting applications, the CAD 70,000
// annual value, the two-year non-renewable term, and the citizenship and
// research-area scope. Eligibility details already published are kept.
import type { Observation } from "../agent/types"
import { Evidence } from "./evidence"
import { makeDraft, type ScrapeContext, type ScrapeResult, type Scraper } from "./types"
import { cleanLines, hostOf } from "./text"

const HOST = "fellowships-bourses.gc.ca"

function buildBanting(page: Observation, ctx: ScrapeContext): ScrapeResult | null {
  const lines = cleanLines(page.text)
  const statusLine = lines.find((line) =>
    /^We are no longer accepting applications for the Banting Postdoctoral Fellowships program\./i.test(
      line.clean,
    ),
  )
  if (!statusLine) return null

  const evidence = new Evidence([page])
  const title =
    ctx.existing?.title?.trim() || ctx.seed.title.trim() || "Banting Postdoctoral Fellowships"
  const provider =
    ctx.existing?.provider?.trim() || ctx.seed.provider.trim() || "Government of Canada"

  const details = [
    { type: "paragraph" as const, heading: "Program Status", text: statusLine.clean },
  ]
  evidence.add(page, "details", details, statusLine.raw)
  evidence.add(page, "cycles[0].status", "closed", statusLine.raw)

  const valueLine = lines.find((line) => /^\$70,000 per year \(taxable\)$/i.test(line.clean))
  const durationLine = lines.find((line) => /^2 years \(non-renewable\)$/i.test(line.clean))
  const otherBenefits = [
    "$70,000 per year (taxable)",
    "2 years (non-renewable)",
  ]
  if (valueLine && durationLine) {
    const start = page.text.indexOf(valueLine.raw)
    const endAt = page.text.indexOf(durationLine.raw, start)
    const quote =
      start >= 0 && endAt >= 0
        ? page.text.slice(start, endAt + durationLine.raw.length)
        : valueLine.raw
    evidence.add(page, "funding.currency", "CAD", valueLine.raw)
    evidence.add(page, "funding.otherBenefits", otherBenefits, quote)
  }

  const draft = makeDraft({
    title,
    provider,
    providerType: "gov",
    country: ctx.existing?.country ?? "Canada",
    funding: {
      currency: valueLine ? "CAD" : null,
      otherBenefits: valueLine && durationLine ? otherBenefits : [],
    },
    details,
    cycles: [
      {
        label: null,
        status: "closed",
        dates: { opens: null, deadline: null, resultsDate: null, studyStart: null },
        apply: { url: null, portalName: null, fee: null },
      },
    ],
  })
  return { draft, support: evidence.list() }
}

export const bantingScraper: Scraper = {
  id: "banting",
  hosts: [HOST],
  sourceIds: ["banting-postdoctoral-fellowships-canada"],
  async scrape(ctx) {
    const page = ctx.pages.find((candidate) =>
      /(?:^|\.)fellowships-bourses\.gc\.ca$/i.test(hostOf(candidate.finalUrl || candidate.url)),
    )
    if (!page) return null
    return buildBanting(page, ctx)
  },
}
