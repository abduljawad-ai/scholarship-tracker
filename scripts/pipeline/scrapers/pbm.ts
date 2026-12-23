// Pakistan Bait-ul-Mal projects page (pbm.gov.pk/projects.html). The page
// carries several schemes; this scraper reads only the Individual Financial
// Assistance (Education) section between its heading and the next scheme.
import type { Observation } from "../agent/types"
import { Evidence } from "./evidence"
import { makeDraft, type ScrapeContext, type ScrapeResult, type Scraper } from "./types"
import { linesOf } from "./text"

const HOST = "pbm.gov.pk"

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

function buildPbm(page: Observation, ctx: ScrapeContext): ScrapeResult | null {
  const hits = linesOf(page.text)
  const start = hits.findIndex((hit) =>
    /Individual Financial Assistance \(Education\)/i.test(cleanLine(hit.line)),
  )
  if (start < 0) return null
  let end = hits.length
  for (let i = start + 1; i < hits.length; i += 1) {
    if (/Orphan Widow Support Program \(OWSP\)/i.test(cleanLine(hits[i]!.line))) {
      end = i
      break
    }
  }
  const lines: ContentLine[] = []
  for (const hit of hits.slice(start, end)) {
    const clean = cleanLine(hit.line)
    if (clean.length === 0) continue
    lines.push({ raw: hit.line, clean })
  }
  if (!lines.some((line) => /PBM supports poor, deserving, and brilliant students/i.test(line.clean))) {
    return null
  }

  const find = (re: RegExp): ContentLine | null =>
    lines.find((line) => re.test(line.clean)) ?? null
  const evidence = new Evidence([page])

  const title =
    ctx.existing?.title?.trim() || ctx.seed.title.trim() || "Individual Financial Assistance (Education)"
  const provider = ctx.existing?.provider?.trim() || ctx.seed.provider.trim() || "Pakistan Bait-ul-Mal (PBM)"

  const other = [
    "Must be a regular/merit-based student in a government institute",
    "Monthly income below Rs. 74,000/-",
    "Government servants and their family members are ineligible",
    "Beneficiaries of similar assistance from other government organizations are ineligible",
  ]
  const otherLines = [
    find(/Assistance is provided only to regular\/merit-based students/i),
    find(/Monthly income below Rs\. 74,000\/-/i),
    find(/^Govt\. servants, even on contract/i),
    find(/^Beneficiaries of similar assistance from other govt\. orgs/i),
  ]
  for (const line of otherLines) {
    if (line) evidence.add(page, "eligibility.other", other, line.raw)
  }

  const payLine = find(/PBM pays university fees \(including boarding charges\)/i)
  if (payLine) {
    evidence.add(page, "funding.type", "tuition", payLine.raw)
    evidence.add(page, "funding.tuitionCovered", true, payLine.raw)
    evidence.add(page, "funding.otherBenefits", ["Boarding charges"], payLine.raw)
  }

  const documents: string[] = []
  const documentLines: Array<[RegExp, string]> = [
    [/^Application with address, thumb signature, CNIC\/B-form/i, "Application with address, thumb signature, CNIC/B-form (if < 18 years)"],
    [/^Bonafide certificate \(PBM format\) signed by Head of Institution/i, "Bonafide certificate (PBM format) signed by Head of Institution"],
    [/^Educational testimonial \(certificates copy\)/i, "Educational testimonial (certificates copy)"],
    [/^Affidavit filled by parents/i, "Affidavit filled by parents"],
    [/^Fee slip or structure of the institute/i, "Fee slip or structure of the institute"],
  ]
  for (const [re, value] of documentLines) {
    const line = find(re)
    if (!line) continue
    documents.push(value)
    evidence.add(page, "guide.documents", documents, line.raw)
  }

  const draft = makeDraft({
    title,
    provider,
    providerType: "gov",
    country: "Pakistan",
    eligibility: { other },
    funding: {
      type: payLine ? "tuition" : "unknown",
      tuitionCovered: payLine ? true : null,
      otherBenefits: payLine ? ["Boarding charges"] : [],
    },
    guide: { documents },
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

export const pbmScraper: Scraper = {
  id: "pbm",
  hosts: [HOST],
  async scrape(ctx) {
    const page = ctx.pages.find((candidate) => {
      const host = hostOf(candidate.finalUrl || candidate.url)
      return /(?:^|\.)pbm\.gov\.pk$/i.test(host)
    })
    if (!page) return null
    return buildPbm(page, ctx)
  },
}
