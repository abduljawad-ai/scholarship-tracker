// Sindh School Education and Literacy Department — Girls Stipend page
// (sindheducation.gov.pk/pages.jsp?page=GirlsStipendProgram-...).
// The page describes the stipend for girls in Classes VI–X in government
// schools and the amount paid. It states no deadline or application URL.
import type { Observation } from "../agent/types"
import { Evidence } from "./evidence"
import { makeDraft, type ScrapeContext, type ScrapeResult, type Scraper } from "./types"
import { linesOf } from "./text"

const HOST = "sindheducation.gov.pk"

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

function buildGirlsStipend(page: Observation, ctx: ScrapeContext): ScrapeResult | null {
  const hits = linesOf(page.text)
  const start = hits.findIndex((hit) =>
    /^Girls Stipend Program\b/i.test(cleanLine(hit.line)),
  )
  if (start < 0) return null
  let end = hits.length
  for (let i = start + 1; i < hits.length; i += 1) {
    if (/^ABOUT SELD$/i.test(cleanLine(hits[i]!.line))) {
      end = i
      break
    }
  }
  const content: ContentLine[] = []
  for (const hit of hits.slice(start + 1, end)) {
    const clean = cleanLine(hit.line)
    if (clean.length === 0) continue
    content.push({ raw: hit.line, clean })
  }
  const rangeLine = content.find((line) => /Class VI\s*[–-]\s*X/i.test(line.clean))
  if (!rangeLine) return null

  const evidence = new Evidence([page])
  const title = ctx.existing?.title?.trim() || ctx.seed.title.trim() || "Girls Stipend Program"
  const provider =
    ctx.existing?.provider?.trim() ||
    ctx.seed.provider.trim() ||
    "School Education and Literacy Department, Government of Sindh"

  const levels = ["grade-6", "grade-7", "grade-8", "matric"]
  evidence.add(page, "fundedLevels", levels, rangeLine.raw)
  evidence.add(page, "applicantStages", levels, rangeLine.raw)

  const other = ["Girl students in government schools, Classes VI to X"]
  evidence.add(page, "eligibility.other", other, rangeLine.raw)

  // The stipend amount is stated, but not as a monthly rate.
  const stipendLine = content.find((line) => /Rs\.?\s*3500\/-/.test(line.clean))
  const amountLine = stipendLine ?? rangeLine
  evidence.add(page, "funding.type", "stipend", rangeLine.raw)
  if (stipendLine) {
    evidence.add(page, "funding.currency", "PKR", amountLine.raw)
  }

  const draft = makeDraft({
    title,
    provider,
    providerType: "gov",
    country: "Pakistan",
    fundedLevels: levels,
    applicantStages: levels,
    eligibility: { other },
    funding: { type: "stipend", currency: stipendLine ? "PKR" : null },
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

export const sindhEducationScraper: Scraper = {
  id: "sindh-education",
  hosts: [HOST],
  async scrape(ctx) {
    const page = ctx.pages.find((candidate) => {
      const host = hostOf(candidate.finalUrl || candidate.url)
      return /(?:^|\.)sindheducation\.gov\.pk$/i.test(host)
    })
    if (!page) return null
    return buildGirlsStipend(page, ctx)
  },
}
