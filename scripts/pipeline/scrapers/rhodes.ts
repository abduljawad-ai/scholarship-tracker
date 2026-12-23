// Rhodes Scholarship for Pakistan (rhodeshouse.ox.ac.uk). The Pakistan page
// states the opening and closing dates for the 2026 round and the
// constituency-specific eligibility note. The award package is on the general
// scholarship page, not here.
import type { Observation } from "../agent/types"
import { Evidence } from "./evidence"
import { makeDraft, type ScrapeContext, type ScrapeResult, type Scraper } from "./types"
import { cleanLines, hostOf, parseDateIn } from "./text"

const HOST = "rhodeshouse.ox.ac.uk"

function buildRhodes(page: Observation, ctx: ScrapeContext): ScrapeResult | null {
  const lines = cleanLines(page.text)
  const marker = lines.find((line) =>
    /^There are two Scholarships available each year for Pakistan\./i.test(line.clean),
  )
  if (!marker) return null

  const evidence = new Evidence([page])
  const title =
    ctx.existing?.title?.trim() || ctx.seed.title.trim() || "The Rhodes Scholarship for Pakistan"
  const provider = ctx.existing?.provider?.trim() || ctx.seed.provider.trim() || "The Rhodes Trust"

  const aboutLine = lines.find((line) =>
    /^The Rhodes Scholarship is a life-changing postgraduate opportunity/i.test(line.clean),
  )
  const details = aboutLine
    ? [{ type: "paragraph" as const, heading: "About the Scholarship", text: aboutLine.clean }]
    : undefined
  if (aboutLine && details) evidence.add(page, "details", details, aboutLine.raw)

  const noteLine = lines.find((line) =>
    /^As the Rhodes Scholarships are place-based, the eligibility criteria, application requirements and selection process vary slightly/i.test(
      line.clean,
    ),
  )
  const noteText = noteLine
    ? "As the Rhodes Scholarships are place-based, the eligibility criteria, application requirements and selection process vary slightly depending on which constituency you are applying for."
    : ""
  const other = noteText ? [noteText] : []
  if (noteLine && noteText) evidence.add(page, "eligibility.other", other, noteText)

  const openingLine = lines.find((line) => /^Opening date:\s*/i.test(line.clean))
  const closingLine = lines.find((line) => /^Closing date:\s*/i.test(line.clean))
  const opens = openingLine ? parseDateIn(openingLine.clean) : null
  const deadline = closingLine ? parseDateIn(closingLine.clean) : null
  if (!opens && !deadline) return null

  if (openingLine && opens) evidence.add(page, "cycles[0].dates.opens", opens, openingLine.raw)
  if (closingLine && deadline) {
    evidence.add(page, "cycles[0].dates.deadline", deadline, closingLine.raw)
  }

  const draft = makeDraft({
    title,
    provider,
    providerType: "foundation",
    country: ctx.existing?.country ?? "Pakistan",
    eligibility: { other },
    details,
    cycles: [
      {
        label: null,
        status: null,
        dates: { opens, deadline, resultsDate: null, studyStart: null },
        apply: { url: null, portalName: null, fee: null },
      },
    ],
  })
  return { draft, support: evidence.list() }
}

export const rhodesScraper: Scraper = {
  id: "rhodes",
  hosts: [HOST],
  sourceIds: ["rhodes-scholarship-for-pakistan"],
  async scrape(ctx) {
    const page = ctx.pages.find((candidate) =>
      /(?:^|\.)rhodeshouse\.ox\.ac\.uk$/i.test(hostOf(candidate.finalUrl || candidate.url)),
    )
    if (!page) return null
    return buildRhodes(page, ctx)
  },
}
