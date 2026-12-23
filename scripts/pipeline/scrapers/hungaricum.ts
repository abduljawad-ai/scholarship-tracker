// Stipendium Hungaricum (stipendiumhungaricum.hu/apply). The apply page carries
// the seven-step timeline, the Tempus Public Foundation application route and
// the free Hungarian language course. Funding amounts and deadlines by country
// live in the linked call documents, which this scraper does not read.
import type { Observation } from "../agent/types"
import { Evidence } from "./evidence"
import { makeDraft, type ScrapeContext, type ScrapeResult, type Scraper } from "./types"
import { cleanLines, hostOf, parseDateIn, type CleanLine } from "./text"

const HOST = "stipendiumhungaricum.hu"

function buildHungaricum(page: Observation, ctx: ScrapeContext): ScrapeResult | null {
  const lines = cleanLines(page.text)
  const timelineStart = lines.findIndex((line) => /^Application timeline$/i.test(line.clean))
  if (timelineStart < 0) return null

  const timeline: string[] = []
  const dates: Array<{ iso: string; label: string; quote: string }> = []
  for (let i = timelineStart + 1; i < lines.length - 1; i += 1) {
    const dateLine = lines[i]!
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateLine.clean)) {
      if (/^Useful Documents$/i.test(dateLine.clean)) break
      continue
    }
    const labelLine = lines[i + 1]
    if (!labelLine) break
    const iso = parseDateIn(dateLine.clean)
    if (!iso) continue
    timeline.push(`${dateLine.clean}: ${labelLine.clean}`)
    dates.push({ iso, label: labelLine.clean, quote: `${dateLine.raw}\n${labelLine.raw}` })
    i += 1
  }
  if (dates.length === 0) return null

  const evidence = new Evidence([page])
  const title =
    ctx.existing?.title?.trim() ||
    ctx.seed.title.trim() ||
    "Stipendium Hungaricum Scholarship Programme"
  const provider =
    ctx.existing?.provider?.trim() ||
    ctx.seed.provider.trim() ||
    "Tempus Public Foundation / Ministry of Foreign Affairs and Trade of Hungary"

  const levelLines = [
    lines.find((line) => /CALL FOR APPLICATIONS – BA\/BSC, MA\/MSC/i.test(line.clean)),
    lines.find((line) => /CALL FOR APPLICATIONS – DOCTORAL/i.test(line.clean)),
  ].filter((line): line is CleanLine => line !== undefined)
  const fundedLevels = levelLines.length > 0 ? ["bachelor", "master", "phd"] : []
  if (levelLines.length > 0) {
    evidence.add(
      page,
      "fundedLevels",
      fundedLevels,
      levelLines.map((line) => line.raw).join("\n"),
    )
  }

  const courseLine = lines.find((line) =>
    /the Hungarian as a foreign language and culture course \(offered free of charge by the Host Institution\) is compulsory/i.test(
      line.clean,
    ),
  )
  const courseSentence = courseLine
    ? courseLine.clean.slice(courseLine.clean.indexOf("the Hungarian as a foreign language and culture course"))
    : ""
  const courseEnd = courseSentence.indexOf("fall semester of 2020.")
  const courseText =
    courseEnd >= 0 ? courseSentence.slice(0, courseEnd + "fall semester of 2020.".length) : courseSentence
  const otherBenefits = courseText ? [courseText] : []
  if (courseLine && courseText) {
    evidence.add(page, "funding.otherBenefits", otherBenefits, courseText)
  }

  const applyLine = lines.find((line) =>
    /All applications shall be submitted through the online application system of Tempus Public Foundation/i.test(
      line.clean,
    ),
  )
  const steps = applyLine
    ? [
        "All applications shall be submitted through the online application system of Tempus Public Foundation.",
        "After registration, the applicants are able to access the application system and upload the required documents.",
      ]
    : []
  if (applyLine) evidence.add(page, "guide.steps", steps, applyLine.raw)

  if (timeline.length > 0) {
    const first = lines.find((line) => /^Application timeline$/i.test(line.clean))!
    const last = lines.find((line) => line.clean === dates[dates.length - 1]!.label)
    const quote =
      first && last
        ? page.text.slice(
            page.text.indexOf(first.raw),
            page.text.indexOf(last.raw, page.text.indexOf(first.raw)) + last.raw.length,
          )
        : timeline.join("\n")
    evidence.add(page, "guide.timeline", timeline, quote)
  }

  const deadline = dates.find((entry) => /Submitting application/i.test(entry.label)) ?? dates[0]!
  const results = dates.find((entry) => /Notification about selection results/i.test(entry.label))
  const start = dates.find((entry) => /Arrival in Hungary/i.test(entry.label))
  evidence.add(page, "cycles[0].dates.deadline", deadline.iso, deadline.quote)
  if (results) evidence.add(page, "cycles[0].dates.resultsDate", results.iso, results.quote)
  if (start) evidence.add(page, "cycles[0].dates.studyStart", start.iso, start.quote)

  const draft = makeDraft({
    title,
    provider,
    providerType: "gov",
    country: ctx.existing?.country ?? "Hungary",
    fundedLevels,
    funding: { otherBenefits },
    guide: { steps, timeline },
    cycles: [
      {
        label: null,
        status: null,
        dates: {
          opens: null,
          deadline: deadline.iso,
          resultsDate: results?.iso ?? null,
          studyStart: start?.iso ?? null,
        },
        apply: { url: null, portalName: null, fee: null },
      },
    ],
  })
  return { draft, support: evidence.list() }
}

export const hungaricumScraper: Scraper = {
  id: "hungaricum",
  hosts: [HOST],
  sourceIds: ["stipendium-hungaricum-programme"],
  async scrape(ctx) {
    const page = ctx.pages.find((candidate) =>
      /(?:^|\.)stipendiumhungaricum\.hu$/i.test(hostOf(candidate.finalUrl || candidate.url)),
    )
    if (!page) return null
    return buildHungaricum(page, ctx)
  },
}
