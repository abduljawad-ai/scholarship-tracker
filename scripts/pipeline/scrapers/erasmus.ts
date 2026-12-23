// Erasmus Mundus Joint Masters page (erasmus-plus.ec.europa.eu). One page
// describes the programme: who can apply, what a scholarship covers, when to
// apply, and that students apply to the institution running the course. The
// page has no fixed deadline or application URL, so the cycle stays open-ended
// and existing published cycles are kept.
import type { Observation } from "../agent/types"
import { Evidence } from "./evidence"
import { makeDraft, type ScrapeContext, type ScrapeResult, type Scraper } from "./types"
import { linesOf, levelsIn } from "./text"

const HOST = "ec.europa.eu"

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

function buildErasmus(page: Observation, ctx: ScrapeContext): ScrapeResult | null {
  const hits = linesOf(page.text)
  const markerIndex = hits.findIndex((hit) =>
    /^Erasmus Mundus Joint Masters\b/i.test(cleanLine(hit.line)),
  )
  if (markerIndex < 0) return null

  const footerIndex = hits.findIndex(
    (hit, index) =>
      index > markerIndex && /^(?:Related documents|Last updated:?)$/i.test(cleanLine(hit.line)),
  )
  const end = footerIndex >= 0 ? footerIndex : hits.length
  const content: ContentLine[] = []
  for (const hit of hits.slice(markerIndex + 1, end)) {
    const clean = cleanLine(hit.line)
    if (clean.length === 0) continue
    content.push({ raw: hit.line, clean })
  }
  if (content.length < 8) return null

  const evidence = new Evidence([page])

  const title =
    ctx.existing?.title?.trim() ||
    ctx.seed.title.trim() ||
    "Erasmus Mundus Joint Masters"
  const provider =
    ctx.existing?.provider?.trim() ||
    ctx.seed.provider.trim() ||
    "European Commission (Erasmus Mundus)"

  // Award level: from the programme title, then the first award sentence.
  let fundedLevels = levelsIn(title)
  let fundedQuote: ContentLine | null = null
  for (const line of content) {
    const found = levelsIn(line.clean)
    if (found.length === 0) continue
    if (!/\b(?:masters?|degree|study|programme|program)\b/i.test(line.clean)) continue
    if (fundedLevels.length === 0) fundedLevels = found
    if (fundedLevels.some((level) => found.includes(level))) {
      fundedQuote = line
      break
    }
  }
  if (fundedLevels.length > 0 && fundedQuote) {
    evidence.add(page, "fundedLevels", fundedLevels, fundedQuote.raw)
  }

  // Entry requirement: the "What you need" list.
  const needStart = content.findIndex((line) => /^What you need$/i.test(line.clean))
  const adviceStart = content.findIndex(
    (line, index) => index > needStart && /^Advice with your application$/i.test(line.clean),
  )
  const needEnd = adviceStart >= 0 ? adviceStart : content.length
  const needLines = needStart >= 0 ? content.slice(needStart + 1, needEnd) : []
  const bachelorLine = needLines.find((line) => /\bbachelor'?s?\b/i.test(line.clean)) ?? null
  const applicantStages = bachelorLine ? ["bachelor"] : []
  const minDegree = bachelorLine ? "bachelor" : null
  if (bachelorLine) {
    evidence.add(page, "applicantStages", applicantStages, bachelorLine.raw)
    evidence.add(page, "eligibility.minDegree", minDegree, bachelorLine.raw)
  }

  const other: string[] = []
  let otherQuote: ContentLine | null = null
  for (const line of needLines) {
    const clean = line.clean
    if (clean.length < 10 || clean.length > 420) continue
    if (/^You must$/i.test(clean)) continue
    if (clean.endsWith(":")) continue
    if (other.some((entry) => entry.toLowerCase() === clean.toLowerCase())) continue
    other.push(clean)
    if (!otherQuote) otherQuote = line
    if (other.length >= 10) break
  }
  if (other.length > 0 && otherQuote) {
    evidence.add(page, "eligibility.other", other, otherQuote.raw)
  }

  // Funding: the "Scholarships available" section.
  const scholarshipsIndex = content.findIndex((line) => /^Scholarships available$/i.test(line.clean))
  const durationIndex = content.findIndex(
    (line, index) => index > scholarshipsIndex && /^Masters duration$/i.test(line.clean),
  )
  const scholarshipLines =
    scholarshipsIndex >= 0
      ? content.slice(scholarshipsIndex + 1, durationIndex >= 0 ? durationIndex : content.length)
      : []
  const coverLine =
    scholarshipLines.find((line) => /\bScholarships cover your participation costs\b/i.test(line.clean)) ??
    content.find((line) => /\bFull scholarships? (?:are|is) available\b/i.test(line.clean)) ??
    null
  const typeLine =
    coverLine ??
    content.find((line) => /\bFull scholarships? (?:are|is) available\b/i.test(line.clean)) ??
    null
  const fullyFunded = content.some((line) => /\bFull scholarships? (?:are|is) available\b/i.test(line.clean))
  const tuitionCovered = coverLine ? true : null
  const fundingType: "fully-funded" | "tuition" | "unknown" = fullyFunded
    ? "fully-funded"
    : tuitionCovered
      ? "tuition"
      : "unknown"
  if (fundingType !== "unknown" && typeLine) {
    evidence.add(page, "funding.type", fundingType, typeLine.raw)
  }
  if (tuitionCovered !== null && coverLine) {
    evidence.add(page, "funding.tuitionCovered", tuitionCovered, coverLine.raw)
  }

  // The benefit list is the short lines after "Scholarships cover your
  // participation costs" (travel, visa, a living allowance).
  const benefits: ContentLine[] = []
  if (coverLine) {
    const coverIndex = content.indexOf(coverLine)
    for (let i = coverIndex + 1; i < content.length; i += 1) {
      const line = content[i]!
      if (/^Masters duration$/i.test(line.clean)) break
      if (line.clean.length < 3 || line.clean.length > 80) continue
      if (benefits.some((existing) => existing.clean.toLowerCase() === line.clean.toLowerCase())) {
        continue
      }
      benefits.push(line)
      if (benefits.length >= 6) break
    }
  }
  const otherBenefits = benefits.map((line) => line.clean)
  if (benefits.length > 0) {
    const quote = benefits.map((line) => line.raw).join("\n")
    evidence.add(page, "funding.otherBenefits", otherBenefits, quote)
  }

  // Steps: the "Search and apply" section.
  const searchIndex = content.findIndex((line) => /^Search and apply$/i.test(line.clean))
  const whyIndex = content.findIndex((line, index) => index > searchIndex && /^Why apply\?$/i.test(line.clean))
  const steps: ContentLine[] = []
  if (searchIndex >= 0) {
    const searchEnd = whyIndex >= 0 ? whyIndex : content.length
    for (const line of content.slice(searchIndex + 1, searchEnd)) {
      const clean = line.clean
      if (clean.length < 20 || clean.length > 420) continue
      if (/^Search the course catalogue$/i.test(clean)) continue
      if (clean.endsWith(":")) continue
      if (steps.length < 8) steps.push(line)
    }
  }

  // Tips and timeline: explicit advice sentences.
  const tips: ContentLine[] = []
  for (const line of content) {
    if (
      /^(?:A new batch of selected|Each master'?s website has all the details|The Erasmus Mundus Association has resources)/i.test(
        line.clean,
      )
    ) {
      if (tips.length < 8) tips.push(line)
    }
  }
  const timelineLine =
    content.find((line) => /\bsubmit your application between\b/i.test(line.clean)) ?? null
  const timeline = timelineLine ? [timelineLine] : []

  if (steps.length > 0) {
    evidence.add(page, "guide.steps", steps.map((line) => line.clean), steps[0]!.raw)
  }
  if (tips.length > 0) {
    evidence.add(page, "guide.tips", tips.map((line) => line.clean), tips[0]!.raw)
  }
  if (timeline.length > 0 && timelineLine) {
    evidence.add(page, "guide.timeline", timeline, timelineLine.raw)
  }

  const draft = makeDraft({
    title,
    provider,
    providerType: "gov",
    country: "European Union",
    fundedLevels,
    applicantStages,
    eligibility: {
      nationalities: [],
      minDegree,
      other,
    },
    funding: {
      type: fundingType,
      tuitionCovered,
      otherBenefits,
    },
    guide: {
      steps: steps.map((line) => line.clean),
      documents: [],
      tips: tips.map((line) => line.clean),
      timeline: timeline.map((line) => line.clean),
    },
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

export const erasmusScraper: Scraper = {
  id: "erasmus",
  hosts: [HOST],
  async scrape(ctx) {
    const page = ctx.pages.find((candidate) => {
      const host = hostOf(candidate.finalUrl || candidate.url)
      return /(?:^|\.)ec\.europa\.eu$/i.test(host)
    })
    if (!page) return null
    return buildErasmus(page, ctx)
  },
}
