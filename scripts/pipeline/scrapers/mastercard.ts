// Mastercard Foundation Scholars Program (mastercardfdn.org). The page is the
// programme overview and FAQ: it states the secondary/undergraduate/master's
// scope (not PhD), partner-managed applications, the support package and the
// partner-location list. No single deadline exists because each partner sets
// its own.
import type { Observation } from "../agent/types"
import { Evidence } from "./evidence"
import { makeDraft, type ScrapeContext, type ScrapeResult, type Scraper } from "./types"
import { cleanLines, hostOf, levelsIn } from "./text"

const HOST = "mastercardfdn.org"

function buildMastercard(page: Observation, ctx: ScrapeContext): ScrapeResult | null {
  const lines = cleanLines(page.text)
  const overviewLine = lines.find((line) =>
    /^The Mastercard Foundation Scholars Program is a global initiative designed to develop the next generation/i.test(
      line.clean,
    ),
  )
  const levelsLine = lines.find((line) =>
    /^Yes and no\. The Mastercard Foundation Scholars Program provides scholarships at the secondary, undergraduate, and master’s levels\./i.test(
      line.clean,
    ),
  )
  if (!overviewLine || !levelsLine) return null

  const evidence = new Evidence([page])
  const title =
    ctx.existing?.title?.trim() ||
    ctx.seed.title.trim() ||
    "Mastercard Foundation Scholars Program"
  const provider =
    ctx.existing?.provider?.trim() || ctx.seed.provider.trim() || "Mastercard Foundation"

  const details = [
    { type: "paragraph" as const, heading: "Program Overview", text: overviewLine.clean },
  ]
  evidence.add(page, "details", details, overviewLine.raw)

  const fundedLevels = levelsIn(levelsLine.clean).filter((level) => level !== "phd")
  if (fundedLevels.length > 0) evidence.add(page, "fundedLevels", fundedLevels, levelsLine.raw)

  const locationsLine = lines.find((line) =>
    /^Our partner institutions are primarily in Africa, but we also have partners in North and Central America, Europe, and the Middle East\./i.test(
      line.clean,
    ),
  )
  const reachLine = lines.find((line) =>
    /^The Mastercard Foundation Scholars Program is implemented through our partner universities and NGOs that serve young people from underrepresented backgrounds\./i.test(
      line.clean,
    ),
  )
  const other: string[] = []
  if (locationsLine) {
    other.push(locationsLine.clean)
    evidence.add(page, "eligibility.other", [locationsLine.clean], locationsLine.raw)
  }
  if (reachLine) {
    other.push(reachLine.clean)
    evidence.add(page, "eligibility.other", [reachLine.clean], reachLine.raw)
  }

  const coverLine = lines.find((line) =>
    /^The Mastercard Foundation Scholars Program provides financial, psychosocial, and academic support/i.test(
      line.clean,
    ),
  )
  const otherBenefits = coverLine
    ? [
        "tuition fees",
        "accommodation",
        "books and other academic materials",
        "mentoring",
        "counselling",
        "leadership development",
        "a return air ticket to a Scholar’s country of origin, if necessary",
      ]
    : []
  if (coverLine) evidence.add(page, "funding.otherBenefits", otherBenefits, coverLine.raw)

  const applyLine = lines.find((line) =>
    /^The Mastercard Foundation Scholars Program is managed through our partner universities and non-governmental organizations\./i.test(
      line.clean,
    ),
  )
  const steps = applyLine
    ? [
        "Apply through one of the partner universities; the application process and decision-making are managed by the partners.",
      ]
    : []
  if (applyLine) evidence.add(page, "guide.steps", steps, applyLine.raw)

  const deadlineLine = lines.find((line) =>
    /^Each partner in the Mastercard Foundation Scholars Program sets their own deadline\./i.test(
      line.clean,
    ),
  )
  const tips = deadlineLine
    ? [
        "Each partner sets its own deadline; check the partner institution's website for the specific deadline.",
      ]
    : []
  if (deadlineLine) evidence.add(page, "guide.tips", tips, deadlineLine.raw)

  const draft = makeDraft({
    title,
    provider,
    providerType: "foundation",
    country: ctx.existing?.country ?? "Global",
    fundedLevels,
    eligibility: { other },
    funding: { otherBenefits },
    guide: { steps, tips },
    details,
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

export const mastercardScraper: Scraper = {
  id: "mastercard",
  hosts: [HOST],
  sourceIds: ["mastercard-foundation-scholars-program"],
  async scrape(ctx) {
    const page = ctx.pages.find((candidate) =>
      /(?:^|\.)mastercardfdn\.org$/i.test(hostOf(candidate.finalUrl || candidate.url)),
    )
    if (!page) return null
    return buildMastercard(page, ctx)
  },
}
