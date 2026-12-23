// LUMS National Outreach Programme page (nop.lums.edu.pk). The page describes
// the undergraduate scholarship, its application timeline and the online
// application step. The LUMS financial-aid page carries no programme text, so
// it does not match and returns null.
import type { Observation } from "../agent/types"
import { Evidence } from "./evidence"
import { makeDraft, type ScrapeContext, type ScrapeResult, type Scraper } from "./types"
import { parseDateIn } from "./text"

const HOST = "lums.edu.pk"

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
    return new URL(url).hostname.toLowerCase()
  } catch {
    return ""
  }
}

function buildLumsNop(page: Observation, ctx: ScrapeContext): ScrapeResult | null {
  const lines: ContentLine[] = []
  for (const raw of page.text.split("\n")) {
    const clean = cleanLine(raw)
    if (clean.length > 0) lines.push({ raw: raw.trim(), clean })
  }
  const intro = lines.find((line) =>
    /Established in 2001, the LUMS National Outreach Programme \(NOP\) promotes cultural diversity/i.test(
      line.clean,
    ),
  )
  if (!intro) return null
  if (!lines.some((line) => /^NOP Online Application Opens$/i.test(line.clean))) return null

  const find = (re: RegExp): ContentLine | null =>
    lines.find((line) => re.test(line.clean)) ?? null
  const indexOf = (re: RegExp): number => lines.findIndex((line) => re.test(line.clean))
  const evidence = new Evidence([page])

  const title =
    ctx.existing?.title?.trim() || ctx.seed.title.trim() || "LUMS National Outreach Programme (NOP) Scholarship"
  const provider =
    ctx.existing?.provider?.trim() || ctx.seed.provider.trim() || "Lahore University of Management Sciences (LUMS)"

  const degreeLine = find(/pursue undergraduate studies at LUMS/i)
  const fundedLevels = degreeLine ? ["bachelor"] : []
  if (degreeLine) evidence.add(page, "fundedLevels", fundedLevels, degreeLine.raw)

  const marksLine = find(/outstanding Matriculation and FA\/FSc results/i)
  const applicantStages = marksLine ? ["matric", "intermediate"] : []
  if (marksLine) evidence.add(page, "applicantStages", applicantStages, marksLine.raw)

  const assistanceLine = find(/receive comprehensive financial assistance/i)
  if (assistanceLine) {
    evidence.add(page, "funding.type", "fully-funded", assistanceLine.raw)
    evidence.add(page, "funding.otherBenefits", ["Comprehensive financial assistance"], assistanceLine.raw)
  }

  const deadlineLine = find(/^Deadline: Feburary 23, 2027$/i)
  const other = ["Academically exceptional students"]
  if (marksLine) {
    other.push("Outstanding Matriculation and FA/FSc results")
    evidence.add(page, "eligibility.other", other, marksLine.raw)
  }
  if (deadlineLine) {
    // The visible deadline line has a typo; the timeline below carries the
    // same date in a parseable form.
  }

  const opensIndex = indexOf(/^NOP Online Application Opens$/i)
  const deadlineIndex = indexOf(/^Deadline to Submit NOP Online Application$/i)
  const opensDateLine = opensIndex > 0 ? lines[opensIndex - 1]! : null
  const deadlineDateLine = deadlineIndex > 0 ? lines[deadlineIndex - 1]! : null
  const opens = opensDateLine ? parseDateIn(opensDateLine.clean) : null
  const deadline = deadlineDateLine ? parseDateIn(deadlineDateLine.clean) : null
  const timelineLabelLine = find(/Application process 2027-28 is expected to run/i)
  const labelMatch = timelineLabelLine?.clean.match(/\b(20\d{2})-(\d{2})\b/)
  const label = labelMatch ? `${labelMatch[1]}-${labelMatch[2]}` : null

  if (label && timelineLabelLine) evidence.add(page, "cycles[0].label", label, timelineLabelLine.raw)
  if (opens && opensDateLine && opensIndex > 0) {
    evidence.add(page, "cycles[0].dates.opens", opens, `${opensDateLine.raw}\n${lines[opensIndex]!.raw}`)
  }
  if (deadline && deadlineDateLine && deadlineIndex > 0) {
    evidence.add(
      page,
      "cycles[0].dates.deadline",
      deadline,
      `${deadlineDateLine.raw}\n${lines[deadlineIndex]!.raw}`,
    )
  }

  const urlLine = find(/Website: https:\/\/nop\.lums\.edu\.pk/i)
  const url = urlLine ? "https://nop.lums.edu.pk" : null
  if (url && urlLine) evidence.add(page, "cycles[0].apply.url", url, urlLine.raw)

  const applyLine = find(/^Fill out the NOP Online Application before the deadline!?$/i)
  const steps = applyLine ? ["Fill out the NOP Online Application before the deadline"] : []
  if (applyLine) evidence.add(page, "guide.steps", steps, applyLine.raw)

  const draft = makeDraft({
    title,
    provider,
    providerType: "university",
    country: "Pakistan",
    fundedLevels,
    applicantStages,
    eligibility: { other },
    funding: {
      type: assistanceLine ? "fully-funded" : "unknown",
      otherBenefits: assistanceLine ? ["Comprehensive financial assistance"] : [],
    },
    guide: { steps },
    cycles: [
      {
        label,
        status: null,
        dates: { opens, deadline, resultsDate: null, studyStart: null },
        apply: { url, portalName: url ? "NOP Online Application" : null, fee: null },
      },
    ],
  })
  return { draft, support: evidence.list() }
}

export const lumsScraper: Scraper = {
  id: "lums",
  hosts: [HOST],
  sourceIds: ["lums-national-outreach-programme", "lums-financial-aid-program"],
  async scrape(ctx) {
    for (const page of ctx.pages) {
      const host = hostOf(page.finalUrl || page.url)
      if (!/(?:^|\.)lums\.edu\.pk$/i.test(host)) continue
      const result = buildLumsNop(page, ctx)
      if (result) return result
    }
    return null
  },
}
