// Chevening country scholarship pages (chevening.org/scholarship/<country>/).
// The page is a short landing page: a "Chevening in <country>" heading, a
// status banner ("Closed for applications" / "Applications are closed"), a
// short "How to apply" list, and tips. The detailed eligibility rules live on
// a separate site page that this scraper does not read, so it publishes only
// what the country page itself states.
import type { Observation } from "../agent/types"
import { Evidence } from "./evidence"
import { makeDraft, type ScrapeContext, type ScrapeResult, type Scraper } from "./types"
import { linesOf, levelsIn } from "./text"

const HOST = "chevening.org"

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

function buildChevening(page: Observation, ctx: ScrapeContext): ScrapeResult | null {
  const hits = linesOf(page.text)
  const markerIndex = hits.findIndex((hit) => /^Chevening in\s+\S+/i.test(cleanLine(hit.line)))
  if (markerIndex < 0) return null

  const footerIndex = hits.findIndex(
    (hit, index) => index > markerIndex && /^Subscribe to our newsletter$/i.test(cleanLine(hit.line)),
  )
  const end = footerIndex >= 0 ? footerIndex : hits.length
  const content: ContentLine[] = []
  for (const hit of hits.slice(markerIndex + 1, end)) {
    const clean = cleanLine(hit.line)
    if (clean.length === 0) continue
    content.push({ raw: hit.line, clean })
  }
  if (content.length < 3) return null

  const evidence = new Evidence([page])

  const title =
    ctx.existing?.title?.trim() ||
    ctx.seed.title.trim() ||
    "Chevening Scholarship"
  const provider =
    ctx.existing?.provider?.trim() ||
    ctx.seed.provider.trim() ||
    "UK Foreign, Commonwealth and Development Office"

  // Status: the banner or the "Applications for YYYY-YYYY ... are now closed"
  // sentence. Nothing is inferred from a missing banner.
  const closedLine =
    content.find((line) => /\bApplications for \d{4}-\d{4}\b.*\bare now closed\b/i.test(line.clean)) ??
    content.find((line) => /^Closed for applications$/i.test(line.clean)) ??
    content.find((line) => /^Applications are closed$/i.test(line.clean)) ??
    null
  const openLine =
    content.find((line) => /\bApplications for \d{4}-\d{4}\b.*\bare now open\b/i.test(line.clean)) ??
    content.find((line) => /^Applications are open$/i.test(line.clean)) ??
    null
  const status: "open" | "closed" | null = closedLine
    ? "closed"
    : openLine
      ? "open"
      : null
  const statusLine = closedLine ?? openLine
  if (status && statusLine) {
    evidence.add(page, "cycles[0].status", status, statusLine.raw)
  }

  // The cycle label is the YYYY-YYYY academic year the status sentence names.
  const labelLine =
    content.find((line) => /\bApplications for (\d{4}-\d{4})\b/i.test(line.clean)) ??
    content.find((line) => /\b(\d{4}-\d{4}) Chevening Scholarships\b/i.test(line.clean)) ??
    null
  const label =
    labelLine?.clean.match(/\b(\d{4}-\d{4})\b/)?.[1] ?? null
  if (label && labelLine) {
    evidence.add(page, "cycles[0].label", label, labelLine.raw)
  }

  // Award level from the page's own course wording.
  let fundedLevels: string[] = []
  let fundedQuote: ContentLine | null = null
  for (const line of content) {
    const levels = levelsIn(line.clean)
    if (levels.length === 0) continue
    if (!/\b(?:course|courses|degree|study|scholarship|programme|program)\b/i.test(line.clean)) {
      continue
    }
    fundedLevels = levels
    fundedQuote = line
    break
  }
  if (fundedLevels.length > 0 && fundedQuote) {
    evidence.add(page, "fundedLevels", fundedLevels, fundedQuote.raw)
  }

  // "How to apply": the list after "To apply, you will need:" are steps; the
  // advice lines below it are tips.
  const howToIndex = content.findIndex((line) => /^How to apply$/i.test(line.clean))
  const steps: ContentLine[] = []
  const tips: ContentLine[] = []
  if (howToIndex >= 0) {
    const needIndex = content.findIndex(
      (line, index) => index > howToIndex && /^To apply, you will need:?$/i.test(line.clean),
    )
    if (needIndex >= 0) {
      for (let i = needIndex + 1; i < content.length; i += 1) {
        const line = content[i]!
        if (/^Additional awards$/i.test(line.clean)) break
        if (line.clean.length < 6) continue
        if (steps.length < 10) steps.push(line)
      }
    }
    for (let i = howToIndex + 1; i < content.length; i += 1) {
      const line = content[i]!
      if (!/^(?:Did you know:|Explore |Research |Look for )/i.test(line.clean)) continue
      if (tips.length < 8) tips.push(line)
    }
  }
  if (steps.length > 0) {
    evidence.add(page, "guide.steps", steps.map((line) => line.clean), steps[0]!.raw)
  }
  if (tips.length > 0) {
    evidence.add(page, "guide.tips", tips.map((line) => line.clean), tips[0]!.raw)
  }

  // An apply URL is published only while the cycle is open and the page shows
  // a real https link.
  let applyUrl: string | null = null
  if (status === "open") {
    for (const line of content) {
      const match = line.clean.match(/https:\/\/[^\s"'<>]+/i)
      if (!match) continue
      const url = match[0].replace(/[.,;)]+$/, "")
      try {
        const parsed = new URL(url)
        if (parsed.protocol !== "https:") continue
      } catch {
        continue
      }
      applyUrl = url
      evidence.add(page, "cycles[0].apply.url", applyUrl, line.raw)
      break
    }
  }

  const draft = makeDraft({
    title,
    provider,
    providerType: "gov",
    country: "United Kingdom",
    fundedLevels,
    applicantStages: [],
    eligibility: { nationalities: [] },
    funding: { type: "unknown" },
    guide: {
      steps: steps.map((line) => line.clean),
      documents: [],
      tips: tips.map((line) => line.clean),
      timeline: [],
    },
    cycles: [
      {
        label,
        status,
        dates: { opens: null, deadline: null, resultsDate: null, studyStart: null },
        apply: { url: applyUrl, portalName: null, fee: null },
      },
    ],
  })

  return { draft, support: evidence.list() }
}

export const cheveningScraper: Scraper = {
  id: "chevening",
  hosts: [HOST],
  async scrape(ctx) {
    const page = ctx.pages.find((candidate) => {
      const host = hostOf(candidate.finalUrl || candidate.url)
      return /(?:^|\.)chevening\.org$/i.test(host)
    })
    if (!page) return null
    return buildChevening(page, ctx)
  },
}
