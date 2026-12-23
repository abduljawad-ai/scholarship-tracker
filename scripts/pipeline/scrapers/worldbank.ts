// World Bank scholarship programmes (worldbank.org/en/programs/scholarships).
// The overview page names the active and inactive programmes and announces the
// 2027 JJ/WBGSP window, but the actual window dates are on linked pages.
import type { Observation } from "../agent/types"
import { Evidence } from "./evidence"
import { makeDraft, type ScrapeContext, type ScrapeResult, type Scraper } from "./types"
import { cleanLines, hostOf } from "./text"

const HOST = "worldbank.org"

function buildWorldBank(page: Observation, ctx: ScrapeContext): ScrapeResult | null {
  const lines = cleanLines(page.text)
  const programLine = lines.find((line) =>
    /^Joint Japan\/World Bank Graduate Scholarship Program \(JJ\/WBGSP\):/i.test(line.clean),
  )
  const windowLine = lines.find((line) =>
    /^Dates of the 2027 application windows for developing country nationals have been announced\./i.test(
      line.clean,
    ),
  )
  if (!programLine && !windowLine) return null

  const evidence = new Evidence([page])
  const title =
    ctx.existing?.title?.trim() ||
    ctx.seed.title.trim() ||
    "Joint Japan/World Bank Graduate Scholarship Program (JJ/WBGSP)"
  const provider =
    ctx.existing?.provider?.trim() || ctx.seed.provider.trim() || "World Bank / Government of Japan"

  const details = programLine
    ? [{ type: "paragraph" as const, heading: "About JJ/WBGSP", text: programLine.clean }]
    : undefined
  if (programLine && details) evidence.add(page, "details", details, programLine.raw)

  const label = windowLine ? "2027" : null
  if (windowLine && label) evidence.add(page, "cycles[0].label", label, windowLine.raw)

  const draft = makeDraft({
    title,
    provider,
    providerType: "org",
    country: ctx.existing?.country ?? "International",
    details,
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

export const worldBankScraper: Scraper = {
  id: "worldbank",
  hosts: [HOST],
  sourceIds: ["world-bank-jjwbgsp-scholarship"],
  async scrape(ctx) {
    const page = ctx.pages.find((candidate) =>
      /(?:^|\.)worldbank\.org$/i.test(hostOf(candidate.finalUrl || candidate.url)),
    )
    if (!page) return null
    return buildWorldBank(page, ctx)
  },
}
