// Hong Kong PhD Fellowship Scheme (cerg1.ugc.edu.hk). The page states the
// scheme background, the eight eligible universities, the 2026/27 stipend and
// travel allowance, the 400 awards for 2027/28, and the selection criteria.
// The application window is not stated on this page.
import type { Observation } from "../agent/types"
import { Evidence } from "./evidence"
import { makeDraft, type ScrapeContext, type ScrapeResult, type Scraper } from "./types"
import { cleanLines, hostOf } from "./text"

const HOST = "ugc.edu.hk"

function buildHongKong(page: Observation, ctx: ScrapeContext): ScrapeResult | null {
  const lines = cleanLines(page.text)
  const backgroundLine = lines.find((line) =>
    /^Established by the Research Grants Council \(RGC\) of Hong Kong in 2009, the Hong Kong PhD Fellowship Scheme \(HKPFS\)/i.test(
      line.clean,
    ),
  )
  if (!backgroundLine) return null

  const evidence = new Evidence([page])
  const title =
    ctx.existing?.title?.trim() || ctx.seed.title.trim() || "Hong Kong PhD Fellowship Scheme"
  const provider =
    ctx.existing?.provider?.trim() ||
    ctx.seed.provider.trim() ||
    "Research Grants Council (RGC) of Hong Kong"

  const details = [
    { type: "paragraph" as const, heading: "About the Fellowship", text: backgroundLine.clean },
  ]
  evidence.add(page, "details", details, backgroundLine.raw)

  const candidatesStart = lines.findIndex((line) =>
    /^Candidates who are seeking admission as new full time PhD students/i.test(line.clean),
  )
  const candidatesEnd = lines.find((line) =>
    /^prior work experience and ethnic background, should be eligible to apply\.$/i.test(line.clean),
  )
  if (candidatesStart >= 0 && candidatesEnd) {
    const candidateLines = lines.slice(candidatesStart, lines.indexOf(candidatesEnd) + 1)
    const candidateText = candidateLines.map((line) => line.clean).join(" ")
    const quote = page.text.slice(
      page.text.indexOf(candidateLines[0]!.raw),
      page.text.indexOf(candidatesEnd.raw) + candidatesEnd.raw.length,
    )
    evidence.add(page, "fundedLevels", ["phd"], quote)
    evidence.add(page, "eligibility.other", [candidateText], quote)
  }

  const qualitiesLine = lines.find((line) =>
    /^Applicants should demonstrate outstanding qualities of academic performance/i.test(line.clean),
  )
  if (qualitiesLine) {
    evidence.add(page, "eligibility.other", [qualitiesLine.clean], qualitiesLine.raw)
  }

  const awardLine = lines.find((line) =>
    /^In the 2026\/27 academic year, the Fellowship provides an annual stipend of HK\$344,400/i.test(
      line.clean,
    ),
  )
  const otherBenefits = awardLine
    ? [
        "Annual stipend of HK$344,400",
        "Conference and research-related travel allowance of HK$14,400 per year",
      ]
    : []
  if (awardLine) {
    evidence.add(page, "funding.currency", "HKD", awardLine.raw)
    evidence.add(page, "funding.otherBenefits", otherBenefits, awardLine.raw)
    evidence.add(page, "cycles[0].label", "2027/28", awardLine.raw)
  }

  const draft = makeDraft({
    title,
    provider,
    providerType: "gov",
    country: ctx.existing?.country ?? "Hong Kong",
    fundedLevels: candidatesStart >= 0 && candidatesEnd ? ["phd"] : [],
    eligibility: {
      other: [
        ...(candidatesStart >= 0 && candidatesEnd
          ? [
              lines
                .slice(candidatesStart, lines.indexOf(candidatesEnd) + 1)
                .map((line) => line.clean)
                .join(" "),
            ]
          : []),
        ...(qualitiesLine ? [qualitiesLine.clean] : []),
      ],
    },
    funding: {
      currency: awardLine ? "HKD" : null,
      otherBenefits,
    },
    details,
    cycles: [
      {
        label: awardLine ? "2027/28" : null,
        status: null,
        dates: { opens: null, deadline: null, resultsDate: null, studyStart: null },
        apply: { url: null, portalName: null, fee: null },
      },
    ],
  })
  return { draft, support: evidence.list() }
}

export const hongKongScraper: Scraper = {
  id: "hongkong",
  hosts: [HOST],
  sourceIds: ["hong-kong-phd-fellowship-scheme"],
  async scrape(ctx) {
    const page = ctx.pages.find((candidate) =>
      /(?:^|\.)ugc\.edu\.hk$/i.test(hostOf(candidate.finalUrl || candidate.url)),
    )
    if (!page) return null
    return buildHongKong(page, ctx)
  },
}
