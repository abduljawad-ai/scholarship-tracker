// France Excellence Eiffel (campusfrance.org). The programme page states the
// 2027 call status, the deadline and results date, the two degree levels, the
// age limits by level, and that only French institutions submit applications.
import type { Observation } from "../agent/types"
import { Evidence } from "./evidence"
import { makeDraft, type ScrapeContext, type ScrapeResult, type Scraper } from "./types"
import { cleanLines, hostOf, levelsIn, parseDateIn } from "./text"

const HOST = "campusfrance.org"

function buildEiffel(page: Observation, ctx: ScrapeContext): ScrapeResult | null {
  const lines = cleanLines(page.text)
  const callLine = lines.find((line) => /Call for application 2027 is open\./i.test(line.clean))
  if (!callLine) return null

  const evidence = new Evidence([page])
  const title =
    ctx.existing?.title?.trim() ||
    ctx.seed.title.trim() ||
    "France Excellence Eiffel Scholarship Program"
  const provider =
    ctx.existing?.provider?.trim() || ctx.seed.provider.trim() || "Campus France"

  const overviewLine = lines.find((line) =>
    /The Eiffel Excellence Scholarship Program was established/i.test(line.clean),
  )
  const details = overviewLine
    ? [{ type: "paragraph" as const, heading: "Program Overview", text: overviewLine.clean }]
    : undefined
  if (overviewLine && details) evidence.add(page, "details", details, overviewLine.raw)

  const levelsLine =
    lines.find((line) => /masters and PhD programs/i.test(line.clean)) ?? overviewLine
  const fundedLevels = levelsLine ? levelsIn(levelsLine.clean) : []
  if (levelsLine && fundedLevels.length > 0) {
    evidence.add(page, "fundedLevels", fundedLevels, levelsLine.raw)
  }

  const other: string[] = []
  const ageLine = lines.find((line) => /up to 29 years old at master’s level/i.test(line.clean))
  if (ageLine) {
    other.push(
      "applicants up to 29 years old at master’s level, and applicants up to 35 years old at PhD level",
    )
  }
  const institutionLine = lines.find((line) =>
    /Only applications submitted by French higher education institutions are accepted\./i.test(
      line.clean,
    ),
  )
  if (institutionLine) other.push(institutionLine.clean)
  if (other.length > 0) {
    const start = ageLine ? page.text.indexOf(ageLine.raw) : -1
    const endAt = institutionLine ? page.text.indexOf(institutionLine.raw, Math.max(0, start)) : -1
    const quote =
      start >= 0 && endAt >= 0 && institutionLine
        ? page.text.slice(start, endAt + institutionLine.raw.length)
        : (ageLine?.raw ?? institutionLine?.raw ?? "")
    evidence.add(page, "eligibility.other", other, quote)
  }

  const deadlineLine = lines.find((line) =>
    /Deadline for the reception of applications by Campus France/i.test(line.clean),
  )
  const deadline = deadlineLine ? parseDateIn(deadlineLine.clean) : null
  if (deadlineLine && deadline) {
    evidence.add(page, "cycles[0].dates.deadline", deadline, deadlineLine.raw)
  }
  const resultsLine = lines.find((line) =>
    /Publication of results:\s*from the 12th of April, 2027/i.test(line.clean),
  )
  const results = resultsLine ? parseDateIn(resultsLine.clean) : null
  if (resultsLine && results) {
    evidence.add(page, "cycles[0].dates.resultsDate", results, resultsLine.raw)
  }

  evidence.add(page, "cycles[0].label", "2027", callLine.raw)
  evidence.add(page, "cycles[0].status", "open", callLine.raw)

  const draft = makeDraft({
    title,
    provider,
    providerType: "gov",
    country: ctx.existing?.country ?? "France",
    fundedLevels,
    eligibility: { other },
    details,
    cycles: [
      {
        label: "2027",
        status: "open",
        dates: { opens: null, deadline, resultsDate: results, studyStart: null },
        apply: { url: null, portalName: null, fee: null },
      },
    ],
  })
  return { draft, support: evidence.list() }
}

export const eiffelScraper: Scraper = {
  id: "eiffel",
  hosts: [HOST],
  sourceIds: ["france-excellence-eiffel-scholarship"],
  async scrape(ctx) {
    const page = ctx.pages.find((candidate) =>
      /(?:^|\.)campusfrance\.org$/i.test(hostOf(candidate.finalUrl || candidate.url)),
    )
    if (!page) return null
    return buildEiffel(page, ctx)
  },
}
