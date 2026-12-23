// Commonwealth Scholarship Commission pages (cscuk.fcdo.gov.uk). The pages
// share a WordPress layout: navigation, a "Select Page" marker, the page title
// and contents list, then the scholarship sections, then a "Copyright Notice"
// footer. Everything read here is a verbatim line of that content.
import type { Observation } from "../agent/types"
import { Evidence } from "./evidence"
import { makeDraft, type ScrapeContext, type ScrapeResult, type Scraper } from "./types"
import { linesOf, levelsIn, parseDateIn } from "./text"

const HOST = "fcdo.gov.uk"

const SECTION_HEADINGS: Record<string, RegExp> = {
  overview: /^Overview$/i,
  "how to apply": /^How to apply$/i,
  "supporting documentation": /^Supporting documentation$/i,
  "advice for applicants": /^Advice for applicants$/i,
  "choosing a university/course": /^Choosing a university\/course$/i,
  "applicant eligibility": /^Applicant eligibility$/i,
  "candidate eligibility": /^Candidate eligibility$/i,
  "eligible countries": /^Eligible countries$/i,
  "completing the application form": /^Completing the application form$/i,
  "selection process and criteria": /^Selection process and criteria$/i,
  "selection process": /^Selection process$/i,
  "tenure and placement": /^Tenure and placement$/i,
  "financial assistance": /^Financial assistance$/i,
  "general conditions": /^General conditions$/i,
  "faqs and enquiries": /^FAQs and enquiries$/i,
  enquiries: /^Enquiries$/i,
}

const MONTHS: Record<string, number> = {
  january: 1,
  february: 2,
  march: 3,
  april: 4,
  may: 5,
  june: 6,
  july: 7,
  august: 8,
  september: 9,
  october: 10,
  november: 11,
  december: 12,
}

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

interface ParsedCsc {
  page: Observation
  titleLine: string
  lines: ContentLine[]
  sections: Map<string, ContentLine[]>
}

function headingKey(clean: string): string | null {
  for (const [key, re] of Object.entries(SECTION_HEADINGS)) {
    if (re.test(clean)) return key
  }
  return null
}

function parseCsc(page: Observation): ParsedCsc | null {
  const hits = linesOf(page.text)
  const selectIndex = hits.findIndex((hit) => cleanLine(hit.line) === "Select Page")
  if (selectIndex < 0) return null
  let end = hits.length
  for (let i = selectIndex + 1; i < hits.length; i += 1) {
    if (/^Copyright Notice\b/i.test(cleanLine(hits[i]!.line))) {
      end = i
      break
    }
  }
  const lines: ContentLine[] = []
  for (const hit of hits.slice(selectIndex + 1, end)) {
    const clean = cleanLine(hit.line)
    if (clean.length === 0) continue
    lines.push({ raw: hit.line, clean })
  }
  if (lines.length < 20) return null
  if (!lines.some((line) => /\bCommonwealth\b.*\bScholarships?\b/i.test(line.clean))) {
    return null
  }
  const titleLine = lines[0]?.clean ?? ""

  // The contents list repeats every heading; the real sections start at the
  // second "Overview" line.
  const overviewIndices: number[] = []
  lines.forEach((line, index) => {
    if (/^Overview$/i.test(line.clean)) overviewIndices.push(index)
  })
  const sectionStart =
    overviewIndices.length >= 2
      ? overviewIndices[1]!
      : overviewIndices.length === 1
        ? overviewIndices[0]!
        : -1
  if (sectionStart < 0) return null

  const sections = new Map<string, ContentLine[]>()
  let current: string | null = null
  for (const line of lines.slice(sectionStart)) {
    const key = headingKey(line.clean)
    if (key) {
      current = key
      if (!sections.has(key)) sections.set(key, [])
      continue
    }
    if (current) {
      sections.get(current)!.push(line)
    }
  }
  if (sections.size < 3) return null
  return { page, titleLine, lines, sections }
}

function isoDate(year: number, month: number, day: number): string | null {
  if (month < 1 || month > 12 || day < 1 || day > 31) return null
  const date = new Date(Date.UTC(year, month - 1, day))
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null
  }
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`
}

/** A closing date with a year, or a day/month resolved from the 2027/28 label. */
function closingDate(
  line: string,
  academicYear: string | null,
): string | null {
  const full = parseDateIn(line)
  if (full) return full
  const dayMonth = line.match(
    /\b(\d{1,2})(?:st|nd|rd|th)?\s+(January|February|March|April|May|June|July|August|September|October|November|December)\b/i,
  )
  if (!dayMonth) return null
  const day = Number(dayMonth[1])
  const month = MONTHS[dayMonth[2]!.toLowerCase()]
  if (!month) return null
  const start = academicYear?.match(/^(\d{4})\//)
  if (!start) return null
  const startYear = Number(start[1])
  // An autumn closing date belongs to the year before the academic year starts.
  const year = month >= 8 ? startYear - 1 : startYear
  return isoDate(year, month, day)
}

function findStipend(lines: ContentLine[]): {
  amount: number
  currency: string
  raw: string
} | null {
  for (const line of lines) {
    const match = line.clean.match(
      /Stipend \(living allowance\) at the rate of\s*£([\d,]+)\s*per month/i,
    )
    if (!match) continue
    const amount = Number(match[1]!.replace(/,/g, ""))
    if (!Number.isFinite(amount) || amount <= 0) continue
    return { amount, currency: "GBP", raw: line.raw }
  }
  return null
}

function findLine(lines: ContentLine[], re: RegExp): ContentLine | null {
  return lines.find((line) => re.test(line.clean)) ?? null
}

function buildCsc(parsed: ParsedCsc, ctx: ScrapeContext): ScrapeResult | null {
  const { page, lines, sections } = parsed
  const evidence = new Evidence([page])

  const title =
    ctx.existing?.title?.trim() ||
    ctx.seed.title.trim() ||
    parsed.titleLine ||
    "Commonwealth Scholarship"
  const provider =
    ctx.existing?.provider?.trim() ||
    ctx.seed.provider.trim() ||
    "Commonwealth Scholarship Commission in the UK"

  // Status and academic year.
  const closedLine = findLine(
    lines,
    /\bapplications?\b[^.\n]{0,160}\b(?:are|is)\s+(?:now\s+)?closed\b/i,
  )
  const openLine = findLine(
    lines,
    /\bapplications?\b[^.\n]{0,160}\b(?:are|is)\s+(?:now\s+)?open\b/i,
  )
  const status: "open" | "closed" | null = closedLine
    ? "closed"
    : openLine
      ? "open"
      : null
  const statusLine = closedLine ?? openLine
  if (status && statusLine) {
    evidence.add(page, "cycles[0].status", status, statusLine.raw)
  }

  const yearLine = findLine(lines, /\bfor the (\d{4}\/\d{2}) academic year\b/i)
  const academicYear = yearLine?.clean.match(/\bfor the (\d{4}\/\d{2}) academic year\b/i)?.[1] ?? null
  if (academicYear && yearLine) {
    evidence.add(page, "cycles[0].label", academicYear, yearLine.raw)
  }

  const deadlineLine = findLine(
    sections.get("how to apply") ?? lines,
    /\bclosing date\b/i,
  )
  let deadline: string | null = null
  if (deadlineLine) {
    deadline = closingDate(deadlineLine.clean, academicYear)
    if (deadline) {
      evidence.add(page, "cycles[0].dates.deadline", deadline, deadlineLine.raw)
    }
  }

  // Award level: title first, then the first award sentence on the page.
  let fundedLevels = levelsIn(title)
  let fundedQuote: ContentLine | null = null
  if (fundedLevels.length > 0) {
    for (const line of lines) {
      const found = levelsIn(line.clean)
      if (fundedLevels.some((level) => found.includes(level))) {
        fundedQuote = line
        break
      }
    }
  } else {
    for (const line of lines) {
      if (!/\b(?:scholarships?|programme|program|course|degree|study)\b/i.test(line.clean)) continue
      const found = levelsIn(line.clean)
      if (found.length === 0) continue
      fundedLevels = found
      fundedQuote = line
      break
    }
  }
  if (fundedLevels.length > 0 && fundedQuote) {
    evidence.add(page, "fundedLevels", fundedLevels, fundedQuote.raw)
  }

  // Eligibility section (name differs between pages).
  const eligibilityLines =
    sections.get("applicant eligibility") ?? sections.get("candidate eligibility") ?? []

  const stageLine = findLine(
    eligibilityLines,
    /\b(?:first degree|bachelor'?s?|undergraduate degree)\b/i,
  )
  const applicantStages = stageLine ? ["bachelor"] : []
  if (stageLine) {
    evidence.add(page, "applicantStages", applicantStages, stageLine.raw)
  }

  const other: string[] = []
  let otherQuote: ContentLine | null = null
  for (const line of eligibilityLines) {
    const clean = line.clean
    if (clean.length < 8 || clean.length > 420) continue
    if (clean.endsWith(":")) continue
    if (clean.startsWith("*")) continue
    if (other.some((entry) => entry.toLowerCase() === clean.toLowerCase())) continue
    other.push(clean)
    if (!otherQuote) otherQuote = line
    if (other.length >= 14) break
  }
  if (other.length > 0 && otherQuote) {
    evidence.add(page, "eligibility.other", other, otherQuote.raw)
  }

  const countryLines = sections.get("eligible countries") ?? []
  const pakistanLine = findLine(countryLines, /^Pakistan$/i)
  const nationalities = pakistanLine ? ["PK"] : []
  if (pakistanLine) {
    evidence.add(page, "eligibility.nationalities", nationalities, pakistanLine.raw)
  }

  // Funding.
  const fundingLines = sections.get("financial assistance") ?? []
  const stipend = findStipend(lines)
  let monthlyStipend: number | null = null
  let currency: string | null = null
  if (stipend) {
    monthlyStipend = stipend.amount
    currency = stipend.currency
    evidence.add(page, "funding.monthlyStipend", stipend.amount, stipend.raw)
    evidence.add(page, "funding.currency", stipend.currency, stipend.raw)
  }
  const tuitionLine = findLine(
    fundingLines,
    /\bApproved tuition fees\b|\bfull fees are covered\b/i,
  )
  const tuitionCovered = tuitionLine ? true : null
  if (tuitionLine) {
    evidence.add(page, "funding.tuitionCovered", true, tuitionLine.raw)
  }
  const benefitLines: ContentLine[] = []
  for (const line of fundingLines) {
    const clean = line.clean
    if (clean.length < 8 || clean.length > 500) continue
    if (clean.endsWith(":")) continue
    if (/^(?:Each scholarship provides|For more information|Please note)/i.test(clean)) continue
    if (/^The CSC’s family allowances/i.test(clean)) continue
    if (benefitLines.some((existing) => existing.clean === clean)) continue
    benefitLines.push(line)
    if (benefitLines.length >= 12) break
  }
  const otherBenefits = benefitLines.map((line) => line.clean)
  if (otherBenefits.length > 0) {
    evidence.add(page, "funding.otherBenefits", otherBenefits, benefitLines[0]!.raw)
  }
  let fundingType: "fully-funded" | "stipend" | "tuition" | "partial" | "unknown" = "unknown"
  if (tuitionCovered && stipend) fundingType = "fully-funded"
  else if (tuitionCovered) fundingType = "tuition"
  else if (stipend) fundingType = "stipend"
  if (fundingType !== "unknown" && tuitionLine) {
    evidence.add(page, "funding.type", fundingType, tuitionLine.raw)
  }

  // Guide: steps and tips from How to apply, documents from Supporting documentation.
  const howTo = sections.get("how to apply") ?? []
  const supporting = sections.get("supporting documentation") ?? []
  const steps: ContentLine[] = []
  const tips: ContentLine[] = []
  const documents: ContentLine[] = []

  const TIP_RE =
    /^(?:Please note|Candidates are advised|Candidates are asked|Please remember|Users should|The CSC will not accept|Applications will be considered ineligible|The references must be uploaded|References must clearly)/i

  for (const line of howTo) {
    const clean = line.clean
    if (clean.length < 8 || clean.length > 420) continue
    if (/\bnow closed\b/i.test(clean)) continue
    if (/\bclosing date\b/i.test(clean)) continue
    if (/^Please note that this opportunity is for study/i.test(clean)) continue
    if (clean.endsWith(":")) continue
    if (TIP_RE.test(clean)) {
      if (tips.length < 12) tips.push(line)
      continue
    }
    if (steps.length < 12) steps.push(line)
  }

  const DOC_RE =
    /^(?:Proof that|Full transcripts|References from at least|A supporting statement)\b/i
  for (const line of supporting) {
    const clean = line.clean
    if (clean.length < 8 || clean.length > 500) continue
    if (clean.endsWith(":")) continue
    if (DOC_RE.test(clean)) {
      if (documents.length < 10) documents.push(line)
      continue
    }
    if (TIP_RE.test(clean) && tips.length < 12) tips.push(line)
  }

  if (steps.length > 0) {
    evidence.add(page, "guide.steps", steps.map((line) => line.clean), steps[0]!.raw)
  }
  if (documents.length > 0) {
    evidence.add(
      page,
      "guide.documents",
      documents.map((line) => line.clean),
      documents[0]!.raw,
    )
  }
  if (tips.length > 0) {
    evidence.add(page, "guide.tips", tips.map((line) => line.clean), tips[0]!.raw)
  }

  const draft = makeDraft({
    title,
    provider,
    providerType: "gov",
    country: "United Kingdom",
    fundedLevels,
    applicantStages,
    eligibility: {
      nationalities,
      ageMax: null,
      minDegree: null,
      minMarks: null,
      englishTest: null,
      experienceYears: null,
      other,
    },
    funding: {
      type: fundingType,
      tuitionCovered,
      monthlyStipend,
      currency,
      otherBenefits,
    },
    guide: {
      steps: steps.map((line) => line.clean),
      documents: documents.map((line) => line.clean),
      tips: tips.map((line) => line.clean),
      timeline: [],
    },
    cycles: [
      {
        label: academicYear,
        status,
        dates: {
          opens: null,
          deadline,
          resultsDate: null,
          studyStart: null,
        },
        apply: { url: null, portalName: null, fee: null },
      },
    ],
  })

  return { draft, support: evidence.list() }
}

export const cscScraper: Scraper = {
  id: "commonwealth",
  hosts: [HOST],
  async scrape(ctx) {
    const page = ctx.pages.find((candidate) => {
      const host = hostOf(candidate.finalUrl || candidate.url)
      return /(?:^|\.)fcdo\.gov\.uk$/i.test(host)
    })
    if (!page) return null
    const parsed = parseCsc(page)
    if (!parsed) return null
    return buildCsc(parsed, ctx)
  },
}
