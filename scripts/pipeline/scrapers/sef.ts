// Sindh Education Foundation scholarship page (sef.org.pk/scholarship).
// The page is the SSESP introduction plus an announcements ticker that states
// the Class VIII deadline. Everything read here is a verbatim line of the page.
import type { Observation } from "../agent/types"
import { Evidence } from "./evidence"
import { makeDraft, type ScrapeContext, type ScrapeResult, type Scraper } from "./types"
import { linesOf, parseDateIn } from "./text"

const HOST = "sef.org.pk"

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

function buildSef(page: Observation, ctx: ScrapeContext): ScrapeResult | null {
  const hits = linesOf(page.text)
  const introIndex = hits.findIndex((hit) => /^INTRODUCTION$/.test(cleanLine(hit.line)))
  if (introIndex < 0) return null
  const intro = hits[introIndex]!
  const next = hits[introIndex + 1]
  if (!next) return null
  const introText = cleanLine(next.line)
  if (!/Sindh School Education Scholarship Program|SSESP/i.test(introText)) return null

  const content: ContentLine[] = []
  for (let i = introIndex; i < hits.length; i += 1) {
    const clean = cleanLine(hits[i]!.line)
    if (i > introIndex && /^(?:About Sef|Recent News|Scholarship)$/i.test(clean)) break
    if (clean.length === 0) continue
    content.push({ raw: hits[i]!.line, clean })
  }

  const evidence = new Evidence([page])
  const title =
    ctx.existing?.title?.trim() ||
    ctx.seed.title.trim() ||
    "Sindh School Education Scholarship Program (SSESP)"
  const provider =
    ctx.existing?.provider?.trim() ||
    ctx.seed.provider.trim() ||
    "Sindh Education Foundation, Government of Sindh"

  // The ticker states the Class VIII deadline and the academic year.
  const announcement = hits.find((hit) =>
    /^SSESP Scholarships for Class VIII\b/i.test(cleanLine(hit.line)),
  )
  const deadline = announcement ? parseDateIn(cleanLine(announcement.line)) : null
  const yearLine = hits.find((hit) => /\bAY\s+(\d{4})-(\d{2})\b/i.test(cleanLine(hit.line)))
  const yearMatch = yearLine?.line.match(/\bAY\s+(\d{4})-(\d{2})\b/i)
  const label = yearMatch ? `${yearMatch[1]}-${yearMatch[2]}` : null
  if (label && yearLine) evidence.add(page, "cycles[0].label", label, yearLine.line)
  if (deadline && announcement) {
    evidence.add(page, "cycles[0].dates.deadline", deadline, announcement.line)
  }

  // The introduction says the award runs from post-primary up to higher
  // secondary, and that the programme is fully funded.
  const introLine = content.find((line) => /post-primary education/i.test(line.clean))
  const fundedLevels = ["matric", "intermediate"]
  if (introLine) evidence.add(page, "fundedLevels", fundedLevels, introLine.raw)

  const fullyFunded = content.find((line) => /fully funded scholarship program/i.test(line.clean))
  if (fullyFunded) evidence.add(page, "funding.type", "fully-funded", fullyFunded.raw)

  const applicantStages = announcement ? ["grade-8"] : []
  if (announcement && applicantStages.length > 0) {
    evidence.add(page, "applicantStages", applicantStages, announcement.line)
  }
  const other: string[] = []
  if (announcement) {
    other.push("SSESP Scholarships for Class VIII")
    evidence.add(page, "eligibility.other", other, announcement.line)
  }

  const draft = makeDraft({
    title,
    provider,
    providerType: "gov",
    country: "Pakistan",
    fundedLevels,
    applicantStages,
    eligibility: { other },
    funding: { type: "fully-funded" },
    cycles: [
      {
        label,
        status: "closed",
        dates: { opens: null, deadline, resultsDate: null, studyStart: null },
        apply: { url: null, portalName: null, fee: null },
      },
    ],
  })

  return { draft, support: evidence.list() }
}

export const sefScraper: Scraper = {
  id: "sef",
  hosts: [HOST],
  async scrape(ctx) {
    const page = ctx.pages.find((candidate) => {
      const host = hostOf(candidate.finalUrl || candidate.url)
      return /(?:^|\.)sef\.org\.pk$/i.test(host)
    })
    if (!page) return null
    return buildSef(page, ctx)
  },
}
