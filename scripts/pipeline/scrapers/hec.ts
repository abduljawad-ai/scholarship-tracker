// HEC scholarship pages (hec.gov.pk/english/scholarshipsgrants/<SLUG>/Pages/...).
// Every HEC scholarship page shares the same CMS layout: navigation, a
// "Page Content" heading, the scholarship's own text, then "Page Image" /
// "Go" / "Sign In". The main page is the introduction; a small fixed set of
// section pages (eligibility, financial support, how to apply, ...) carries the
// details. Everything read here is a verbatim line or slice of those pages.
import type { Observation } from "../agent/types"
import { Evidence } from "./evidence"
import { makeDraft, type ScrapeContext, type ScrapeResult, type Scraper } from "./types"
import { linesOf, levelsIn, parseDateIn } from "./text"

const HOST = "hec.gov.pk"

/** Section pages fetched per scholarship slug, in reading order. */
const SUBPAGES: Record<string, string[]> = {
  nbs: [
    "Eligibility-Criteria",
    "Financial-Support",
    "How-To-Apply",
    "Scholarship-Award-Process",
  ],
  ehsaas: [
    "Eligibility-Criteria",
    "Financial-Support",
    "How-to-Apply",
    "Supporting-Documents",
    "Scholarship-Award-Process",
  ],
  gusp: ["Eligibility-Criteria", "Scholarships-covers", "How-to-Apply"],
  iphdfp5000f: [
    "Eligibility-Criteria",
    "Financial-Support",
    "How-to-Apply",
    "Current-Status",
    "Terms-and-Conditions",
  ],
  "us-pakcorridor": ["Eligibility-Criteria", "How-to-Apply", "Documents"],
  ossp: [],
  cgsp: [
    "Program-Offered",
    "Eligibility-Criteria",
    "Financial-Coverage",
    "How-to-Apply",
    "Required-Documents",
  ],
}

const LEVEL_ORDER = ["matric", "intermediate", "bachelor", "master", "phd"] as const

const AWARD_RE =
  /\b(?:scholarships?|fellowships?|studies|study|programme|program|degree|undergraduate|postgraduate)\b/i
const AWARD_EXCLUDE_RE =
  /\b(?:ineligible|not eligible|years? of (?:formal )?education|must have|eligibility criteria)\b/i

interface ContentLine {
  /** Exact slice of the page text, safe as a quote. */
  raw: string
  /** Readable text: zero-width characters and extra spaces removed. */
  clean: string
}

interface ParsedPage {
  page: Observation
  name: string
  lines: ContentLine[]
}

function cleanLine(raw: string): string {
  return raw
    .replace(/[\u200B\uFEFF]/g, "")
    .replace(/\s+/g, " ")
    .trim()
}

function stripListPrefix(value: string): string {
  return value.replace(/^(?:\(?[a-zA-Z0-9]{1,3}[).]|\(?[ivx]{1,4}[).])\s+/i, "").trim()
}

function nameOf(page: Observation): string {
  try {
    const path = new URL(page.finalUrl || page.url).pathname
    const last = path.split("/").pop() ?? ""
    return last.replace(/\.aspx$/i, "").toLowerCase()
  } catch {
    return ""
  }
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname
  } catch {
    return ""
  }
}

/** The scholarship's own text, between "Page Content" and the page footer. */
function parsePage(page: Observation): ParsedPage | null {
  const hits = linesOf(page.text)
  const start = hits.findIndex((hit) => cleanLine(hit.line) === "Page Content")
  if (start < 0) return null
  let end = hits.length
  for (let i = start + 1; i < hits.length; i += 1) {
    const clean = cleanLine(hits[i]!.line)
    if (clean === "Page Image" || clean === "Go" || clean === "Sign In") {
      end = i
      break
    }
  }
  const lines: ContentLine[] = []
  for (const hit of hits.slice(start + 1, end)) {
    const clean = cleanLine(hit.line)
    if (clean.length === 0) continue
    lines.push({ raw: hit.line, clean })
  }
  if (lines.length === 0) return null
  return { page, name: nameOf(page), lines }
}

function orderLevels(levels: Iterable<string>): string[] {
  const set = new Set(levels)
  return LEVEL_ORDER.filter((level) => set.has(level))
}

function pageByName(pages: ParsedPage[], names: string[]): ParsedPage | null {
  const wanted = new Set(names.map((name) => name.toLowerCase()))
  return pages.find((page) => wanted.has(page.name)) ?? null
}

function isClosedLine(clean: string): boolean {
  return (
    /\b(?:closed for (?:applications?|the award|new scholarship|award)|no longer (?:accepting|open)|applications? (?:are |were )?(?:now )?closed)\b/i.test(
      clean,
    ) ||
    /\bscholarships?\b[^.\n]{0,60}\bclosed\b/i.test(clean) ||
    /\bportal\b[^.\n]{0,40}\bclosed\b/i.test(clean)
  )
}

function isOpenLine(clean: string): boolean {
  return (
    /\b(?:scholarships?|applications?)\s+(?:are|is)\s+(?:now\s+)?(?:open|invited|welcome)\b/i.test(
      clean,
    ) ||
    /\bopen for applications\b|\bcall for applications\b/i.test(clean)
  )
}

function currencyOf(token: string): string | null {
  switch (token.toLowerCase()) {
    case "rs":
    case "rs.":
    case "pkr":
      return "PKR"
    case "usd":
    case "us$":
    case "$":
      return "USD"
    case "eur":
    case "€":
      return "EUR"
    case "gbp":
    case "£":
      return "GBP"
    default:
      return null
  }
}

interface StipendHit {
  amount: number
  currency: string
  page: Observation
  raw: string
}

function stipendHits(pages: ParsedPage[]): StipendHit[] {
  const out: StipendHit[] = []
  const re =
    /(RS\.?|PKR|US\$|USD|\$|€|EUR|£|GBP)\s*([\d][\d,]*(?:\.\d+)?)(?:\s*\/-)?[^.\n]{0,40}?(?:per\s+month|a\s+month|\/\s*month|monthly)\b/gi
  for (const page of pages) {
    for (const line of page.lines) {
      for (const match of line.clean.matchAll(re)) {
        const currency = currencyOf(match[1]!)
        const amount = Number(match[2]!.replace(/,/g, ""))
        if (!currency || !Number.isFinite(amount) || amount <= 0) continue
        out.push({ amount, currency, page: page.page, raw: line.raw })
      }
    }
  }
  return out
}

interface QuoteHit {
  page: Observation
  raw: string
}

function titleLevels(title: string, pages: ParsedPage[]): {
  levels: string[]
  quote: QuoteHit | null
} {
  const fromTitle = orderLevels(levelsIn(title))
  if (fromTitle.length > 0) {
    for (const page of pages) {
      for (const hit of linesOf(page.page.text)) {
        const clean = cleanLine(hit.line)
        if (clean.length === 0) continue
        const found = levelsIn(clean)
        if (fromTitle.some((level) => found.includes(level))) {
          return { levels: fromTitle, quote: { page: page.page, raw: hit.line } }
        }
      }
    }
    return { levels: fromTitle, quote: null }
  }

  const found = new Set<string>()
  let quote: QuoteHit | null = null
  for (const page of pages) {
    for (const line of page.lines) {
      if (!AWARD_RE.test(line.clean) || AWARD_EXCLUDE_RE.test(line.clean)) continue
      const levels = levelsIn(line.clean)
      if (levels.length === 0) continue
      for (const level of levels) found.add(level)
      if (!quote) quote = { page: page.page, raw: line.raw }
    }
  }
  return { levels: orderLevels(found), quote }
}

function minDegreeAndStages(
  eligibilityLines: ContentLine[],
  eligibilityPage: Observation | null,
  fundedLevels: string[],
): {
  minDegree: string | null
  minDegreeQuote: QuoteHit | null
  stages: string[]
  stagesQuote: QuoteHit | null
} {
  const degrees = new Set<string>()
  let degreeQuote: QuoteHit | null = null
  const stages = new Set<string>()
  let stagesQuote: QuoteHit | null = null

  for (const line of eligibilityLines) {
    const clean = line.clean
    const ineligible = /\b(?:not eligible|ineligible)\b/i.test(clean)
    if (ineligible) continue
    const quote: QuoteHit | null = eligibilityPage
      ? { page: eligibilityPage, raw: line.raw }
      : null

    if (/\b(?:18\s+years?|ms\/mphil|m\.?phil|master'?s?\s+degree)\b/i.test(clean)) {
      degrees.add("master")
      degreeQuote ??= quote
    }
    if (
      /\b(?:16\s+years?|4[- ]years?\s+bachelor|bachelor'?s?\s+degree|four[- ]year\s+bachelor)\b/i.test(
        clean,
      )
    ) {
      degrees.add("bachelor")
      degreeQuote ??= quote
    }
    if (/\b(?:12\s+years?|intermediate|hssc|fa\/fsc|f\.?sc)\b/i.test(clean)) {
      degrees.add("intermediate")
      degreeQuote ??= quote
    }

    if (/\b12\s+years?\b|\b(?:fa|fsc|f\.sc|hssc)\b|\bintermediate\b/i.test(clean)) {
      stages.add("intermediate")
      stagesQuote ??= quote
    }
    if (
      /\b(?:16\s+years?|4[- ]years?\s+bachelor|bachelor'?s?\s+degree|four[- ]year\s+bachelor)\b/i.test(
        clean,
      )
    ) {
      stages.add("bachelor")
      stagesQuote ??= quote
    }
    if (/\b(?:18\s+years?|ms\/mphil|m\.?phil|master'?s?\s+degree)\b/i.test(clean)) {
      stages.add("master")
      stagesQuote ??= quote
    }
    if (/\b(?:enrolled in|newly admitted students)\b/i.test(clean)) {
      if (/\b(?:undergraduate|bs\b|bachelor)/i.test(clean) || fundedLevels.includes("bachelor")) {
        stages.add("bachelor")
        stagesQuote ??= quote
      }
    }
  }

  // A bachelor award with no explicit entry requirement needs an intermediate
  // qualification; the page states the undergraduate program in that case.
  if (degrees.size === 0 && fundedLevels.includes("bachelor")) {
    degrees.add("intermediate")
  }

  const minDegree = LEVEL_ORDER.find((level) => degrees.has(level)) ?? null
  return {
    minDegree,
    minDegreeQuote: degreeQuote,
    stages: orderLevels(stages),
    stagesQuote,
  }
}

function agesFrom(lines: ContentLine[], page: Observation): {
  value: number | null
  quote: QuoteHit | null
} {
  const found = new Map<number, QuoteHit>()
  for (const line of lines) {
    const clean = line.clean
    const explicit = clean.match(
      /\bmaximum age(?: limit)?\s*(?:is|of|:)?\s*(\d{1,2})\s*years?\b/i,
    )
    const category = clean.match(/\b(\d{1,2})\s*years?\s+(?:for|in case)\b/i)
    const value = explicit ? Number(explicit[1]) : category ? Number(category[1]) : null
    if (value === null || value < 10 || value > 70) continue
    if (!found.has(value)) found.set(value, { page, raw: line.raw })
  }
  if (found.size !== 1) return { value: null, quote: null }
  const [value, quote] = [...found.entries()][0]!
  return { value, quote }
}

function eligibilityOther(eligibilityLines: ContentLine[], page: Observation): {
  values: string[]
  quote: QuoteHit | null
} {
  const values: string[] = []
  let quote: QuoteHit | null = null
  for (let i = 0; i < eligibilityLines.length; i += 1) {
    const line = eligibilityLines[i]!
    let clean = line.clean
    let raw = line.raw
    // A link at the end of a sentence is a separate CMS line. Keep the
    // sentence whole instead of publishing a dangling "by visiting".
    const next = eligibilityLines[i + 1]
    if (
      /(?:\(|by visiting)$/i.test(clean) &&
      next &&
      /^(?:https?:\/\/|www\.|[a-z0-9-]+\.[a-z]{2,}\/?\S*$)/i.test(next.clean)
    ) {
      clean = `${clean} ${next.clean}`
      raw = `${line.raw}\n${next.raw}`
      i += 1
    }
    if (clean.length < 8 || clean.length > 400) continue
    if (clean.endsWith(":")) continue
    if (!/\s/.test(clean)) continue
    if (/^[A-Z0-9 /&().-]+$/.test(clean) && !/\d{4}/.test(clean)) continue
    const value = stripListPrefix(clean)
    if (value.length < 8) continue
    if (values.some((existing) => existing.toLowerCase() === value.toLowerCase())) continue
    values.push(value)
    if (!quote) quote = { page, raw }
    if (values.length >= 14) break
  }
  return { values, quote }
}

function findUrlIn(page: ParsedPage | null): { url: string; raw: string } | null {
  if (!page) return null
  for (const line of page.lines) {
    const match = line.clean.match(/https:\/\/[^\s"'<>]+/i)
    if (!match) continue
    const url = match[0].replace(/[.,;)]+$/, "")
    try {
      const parsed = new URL(url)
      if (parsed.protocol !== "https:") continue
      return { url, raw: line.raw }
    } catch {
      continue
    }
  }
  return null
}

function findDeadline(pages: ParsedPage[]): { iso: string; quote: QuoteHit } | null {
  for (const page of pages) {
    for (let i = 0; i < page.lines.length; i += 1) {
      const line = page.lines[i]!
      if (!/\b(?:deadline|closing date|last date|closes?|closing)\b/i.test(line.clean)) continue
      const sameLine = parseDateIn(line.clean)
      if (sameLine) {
        return { iso: sameLine, quote: { page: page.page, raw: line.raw } }
      }
      // A CMS page may put the label and its date in separate blocks. Keep the
      // quote verbatim as the two adjacent lines.
      for (let j = i + 1; j < Math.min(i + 3, page.lines.length); j += 1) {
        const next = page.lines[j]!
        const iso = parseDateIn(next.clean)
        if (!iso) continue
        return { iso, quote: { page: page.page, raw: `${line.raw}\n${next.raw}` } }
      }
    }
  }
  return null
}

function findLabel(pages: ParsedPage[]): { label: string; quote: QuoteHit } | null {
  for (const page of pages) {
    for (const line of page.lines) {
      const academic = line.clean.match(
        /academic year\/session\s+(.+?)\s+in all areas(?:\s+of\s+studies)?/i,
      )
      if (academic && academic[1]) {
        return { label: academic[1].trim(), quote: { page: page.page, raw: line.raw } }
      }
      const admissions = line.clean.match(
        /\badmissions?\s+in\s+((?:Spring|Fall|Summer|Autumn)(?:\/(?:Spring|Fall|Summer|Autumn))?\s+\d{4})\s+Sessions?\b/i,
      )
      if (admissions && admissions[1]) {
        return { label: admissions[1].trim(), quote: { page: page.page, raw: line.raw } }
      }
      const season = line.clean.match(/\b(Fall|Spring|Summer|Autumn)\s+(\d{4})\s+session\b/i)
      if (season && season[1] && season[2]) {
        return { label: `${season[1]} ${season[2]}`, quote: { page: page.page, raw: line.raw } }
      }
    }
  }
  // Program headings often sit above "Page Content". Read the page head too
  // for an academic-year range when the body does not repeat it.
  for (const page of pages) {
    for (const hit of linesOf(page.page.text)) {
      const clean = cleanLine(hit.line)
      if (clean.length === 0) continue
      const academicYear = clean.match(
        /\b(?:scholarship|program|programme)\b[^\n]{0,80}?\b((?:19|20)\d{2}\s*[-–/]\s*(?:(?:19|20)\d{2}|\d{2}))\b/i,
      )
      if (academicYear && academicYear[1]) {
        return {
          label: academicYear[1].replace(/\s+/g, ""),
          quote: { page: page.page, raw: hit.line },
        }
      }
    }
  }
  return null
}

interface GuideItem {
  value: string
  raw: string
  page: Observation
}

function buildGuide(
  pages: ParsedPage[],
  statusLine: string | null,
): { steps: GuideItem[]; documents: GuideItem[]; tips: GuideItem[] } {
  const steps: GuideItem[] = []
  const documents: GuideItem[] = []
  const tips: GuideItem[] = []

  const howTo = pageByName(pages, ["how-to-apply"])
  if (howTo) {
    const lines = howTo.lines
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i]!
      const clean = line.clean
      if (statusLine && clean === statusLine) continue
      if (/^Please note\b|^Note:?/i.test(clean)) {
        if (tips.length < 8) tips.push({ value: clean, raw: line.raw, page: howTo.page })
        continue
      }
      if (clean.endsWith(":")) {
        const label = clean.slice(0, -1).trim()
        // A form label picks up its URL or its short answer on the next line.
        let urlAt = -1
        let url = ""
        for (let j = i + 1; j < Math.min(i + 5, lines.length); j += 1) {
          const candidate = lines[j]!.clean.match(/^https?:\/\/[^\s]+$/i)
          if (candidate) {
            urlAt = j
            url = candidate[0]
            break
          }
        }
        if (urlAt >= 0) {
          if (steps.length < 18) {
            steps.push({
              value: `${label}: ${url}`,
              raw: `${line.raw}\n${lines[urlAt]!.raw}`,
              page: howTo.page,
            })
          }
          i = urlAt
          continue
        }
        const next = lines[i + 1]
        if (next && next.clean.length >= 4 && !next.clean.endsWith(":")) {
          if (steps.length < 18) {
            steps.push({
              value: `${label}: ${stripListPrefix(next.clean)}`,
              raw: `${line.raw}\n${next.raw}`,
              page: howTo.page,
            })
          }
          i += 1
          continue
        }
        continue
      }
      if (/^Please use Firefox/i.test(clean)) {
        if (tips.length < 8) tips.push({ value: clean, raw: line.raw, page: howTo.page })
        continue
      }
      if (/^(?:select|visit|by visiting)$/i.test(clean) && lines[i + 1]) {
        const next = lines[i + 1]!
        if (next.clean.length >= 4 && next.clean.length <= 200) {
          if (steps.length < 18) {
            steps.push({
              value: `${stripListPrefix(clean)} ${next.clean.replace(/^[“"]/, "")}`,
              raw: `${line.raw}\n${next.raw}`,
              page: howTo.page,
            })
          }
          i += 1
          continue
        }
      }
      if (/\b(?:select|visit)$/i.test(clean) && lines[i + 1]) {
        const next = lines[i + 1]!
        if (next.clean.length >= 4 && next.clean.length <= 200) {
          if (steps.length < 18) {
            steps.push({
              value: `${stripListPrefix(clean)} ${next.clean.replace(/^[“"]/, "")}`,
              raw: `${line.raw}\n${next.raw}`,
              page: howTo.page,
            })
          }
          i += 1
          continue
        }
      }
      if (clean.length < 8 || clean.length > 400) continue
      if (/^https?:\/\//i.test(clean) && !/\s/.test(clean)) continue
      if (/^www\./i.test(clean)) continue
      if (steps.length < 18) {
        steps.push({ value: stripListPrefix(clean), raw: line.raw, page: howTo.page })
      }
    }
  }

  const supporting = pageByName(pages, ["supporting-documents", "required-documents"])
  if (supporting) {
    for (let i = 0; i < supporting.lines.length; i += 1) {
      const line = supporting.lines[i]!
      const clean = line.clean
      if (clean.length < 4 || clean.length > 400) continue
      if (/^(?:Sr\.?no|Supporting Documents|Required Documents)$/i.test(clean)) continue
      if (/^Shortlisted\/nominated candidates\b/i.test(clean)) continue
      if (/^(?:Important Instructions|Additional Details|Disclaimer)$/i.test(clean)) break
      if (/^\d+$/.test(clean)) continue
      if (/^Important Note:?/i.test(clean)) {
        if (tips.length < 8) tips.push({ value: clean, raw: line.raw, page: supporting.page })
        continue
      }
      if (/^After submission\b/i.test(clean)) {
        if (steps.length < 18) {
          steps.push({ value: clean, raw: line.raw, page: supporting.page })
        }
        continue
      }
      if (/\bMinimum \d+ words?\b/i.test(clean)) continue
      if (/^(?:Ensure that|Upload clear|Submission of false|Apply well before|Deadline for|Both applications|Only applications)/i.test(clean)) {
        continue
      }
      if (/^Study Plan or Research Proposal/i.test(clean)) {
        if (documents.length < 14) {
          documents.push({ value: clean.replace(/:$/, ""), raw: line.raw, page: supporting.page })
        }
        continue
      }
      if (clean.endsWith(":")) {
        if (documents.length < 14) {
          documents.push({ value: clean.replace(/:$/, ""), raw: line.raw, page: supporting.page })
        }
        continue
      }
      if (documents.length < 14) {
        documents.push({ value: stripListPrefix(clean), raw: line.raw, page: supporting.page })
      }
    }
  }

  const docsPage = pageByName(pages, ["documents"])
  if (docsPage) {
    for (const line of docsPage.lines) {
      const clean = line.clean
      if (!/^Annex\b/i.test(clean)) continue
      if (documents.length < 14) {
        documents.push({ value: clean, raw: line.raw, page: docsPage.page })
      }
    }
  }

  return { steps, documents, tips }
}

async function buildHec(mainPage: Observation, ctx: ScrapeContext): Promise<ScrapeResult | null> {
  const mainUrl = mainPage.finalUrl || mainPage.url
  const match = /\/scholarshipsgrants\/(.+?)\/Pages\/default\.aspx/i.exec(mainUrl)
  if (!match) return null
  const slug = match[1]!.split("/").filter(Boolean).pop()!.toLowerCase()

  const mainParsed = parsePage(mainPage)
  if (!mainParsed) return null

  const observations: Observation[] = [mainPage]
  const pages: ParsedPage[] = [mainParsed]

  const names = SUBPAGES[slug] ?? []
  const baseUrl = mainUrl.replace(/default\.aspx.*$/i, "")
  for (const name of names) {
    const url = `${baseUrl}${name}.aspx`
    let observation = ctx.pages.find(
      (candidate) =>
        (candidate.finalUrl || candidate.url).toLowerCase() === url.toLowerCase(),
    )
    if (!observation) {
      try {
        observation = await ctx.fetch(url, mainUrl)
      } catch (err) {
        ctx.warnings.push(
          `HEC section ${name} could not be fetched: ${err instanceof Error ? err.message : String(err)}`,
        )
        continue
      }
    }
    observations.push(observation)
    const parsed = parsePage(observation)
    if (parsed) pages.push(parsed)
  }

  const evidence = new Evidence(observations)
  const title =
    ctx.existing?.title?.trim() ||
    ctx.seed.title.trim() ||
    "HEC Scholarship"
  const provider =
    ctx.existing?.provider?.trim() ||
    ctx.seed.provider.trim() ||
    "Higher Education Commission (HEC) Pakistan"

  const { levels: fundedLevels, quote: fundedQuote } = titleLevels(title, pages)
  if (fundedLevels.length > 0 && fundedQuote) {
    evidence.add(fundedQuote.page, "fundedLevels", fundedLevels, fundedQuote.raw)
  }

  const eligibilityPage = pageByName(pages, ["eligibility-criteria"])
  const eligibilityLines = eligibilityPage?.lines ?? []
  const eligibilityObservation = eligibilityPage?.page ?? mainPage

  const { minDegree, minDegreeQuote, stages, stagesQuote } = minDegreeAndStages(
    eligibilityLines,
    eligibilityPage?.page ?? null,
    fundedLevels,
  )
  if (minDegree) {
    const quote =
      minDegreeQuote?.raw ??
      fundedQuote?.raw ??
      eligibilityLines.find((line) => /undergraduate|bachelor/i.test(line.clean))?.raw
    if (quote) {
      evidence.add(
        minDegreeQuote?.page ?? eligibilityPage?.page ?? mainPage,
        "eligibility.minDegree",
        minDegree,
        quote,
      )
    }
  }
  if (stages.length > 0 && stagesQuote) {
    evidence.add(stagesQuote.page, "applicantStages", stages, stagesQuote.raw)
  }

  const nationalityLine = pages
    .flatMap((page) => page.lines.map((line) => ({ page: page.page, line })))
    .find(({ line }) => /\bPakistani|\bPakistan\b/i.test(line.clean))
  const nationalities = nationalityLine ? ["PK"] : []
  if (nationalityLine) {
    evidence.add(
      nationalityLine.page,
      "eligibility.nationalities",
      nationalities,
      nationalityLine.line.raw,
    )
  }

  const age = agesFrom(eligibilityLines, eligibilityObservation)
  if (age.value !== null && age.quote) {
    evidence.add(age.quote.page, "eligibility.ageMax", age.value, age.quote.raw)
  }

  const other = eligibilityOther(eligibilityLines, eligibilityObservation)
  if (other.values.length > 0 && other.quote) {
    evidence.add(other.quote.page, "eligibility.other", other.values, other.quote.raw)
  }

  // Funding: the covers/financial-support pages carry the benefit list.
  const fundingPages = pages.filter((page) =>
    page.name === "financial-support" ||
    page.name === "scholarships-covers" ||
    page.name === "financial-coverage",
  )
  const stipend = stipendHits(pages)
  const distinct = new Map<string, StipendHit>()
  for (const hit of stipend) {
    distinct.set(`${hit.currency}:${hit.amount}`, hit)
  }
  let monthlyStipend: number | null = null
  let currency: string | null = null
  if (distinct.size === 1) {
    const hit = [...distinct.values()][0]!
    monthlyStipend = hit.amount
    currency = hit.currency
    evidence.add(hit.page, "funding.monthlyStipend", hit.amount, hit.raw)
    evidence.add(hit.page, "funding.currency", hit.currency, hit.raw)
  }

  const benefitItems: GuideItem[] = []
  const addBenefit = (value: string, raw: string, page: Observation): void => {
    if (value.length < 6 || value.length > 300) return
    if (/^(?:Sr\.?no|Scholar Payment|Description|Rates)$/i.test(value)) return
    if (/^What does the scholarship cover\?/i.test(value)) return
    if (/covers? funds? for the following expenses/i.test(value)) return
    if (nameOf(page) === "financial-support" && slug === "iphdfp5000f") {
      if (
        !/(?:stipend|tuition fee|book allowance|thesis|laptop|support to university)/i.test(
          value,
        )
      ) {
        return
      }
    }
    if (benefitItems.some((item) => item.value.toLowerCase() === value.toLowerCase())) return
    benefitItems.push({ value, raw, page })
  }
  for (const page of fundingPages) {
    for (let i = 0; i < page.lines.length; i += 1) {
      const line = page.lines[i]!
      const clean = line.clean
      if (/^Important note:?/i.test(clean)) break
      if (clean.length < 4 || clean.length > 260) continue
      if (clean.endsWith(":")) {
        const label = clean.slice(0, -1).trim()
        const next = page.lines[i + 1]
        if (next && next.clean.length >= 4 && !next.clean.endsWith(":")) {
          addBenefit(`${label}: ${next.clean}`, `${line.raw}\n${next.raw}`, page.page)
          i += 1
        }
        if (benefitItems.length >= 10) break
        continue
      }
      addBenefit(clean, line.raw, page.page)
      if (benefitItems.length >= 10) break
    }
    if (benefitItems.length >= 10) break
  }
  const otherBenefits = benefitItems.map((item) => item.value)
  if (otherBenefits.length > 0) {
    evidence.add(
      benefitItems[0]!.page,
      "funding.otherBenefits",
      otherBenefits,
      benefitItems[0]!.raw,
    )
  }

  const fundingLines = fundingPages.flatMap((page) =>
    page.lines.map((line) => ({ page: page.page, line })),
  )
  const tuitionHit = fundingLines.find(
    ({ line }) =>
      /\btuition\b/i.test(line.clean) &&
      !/\b(?:no\/nominal|nominal\/special|no\/nominal\/special)\b/i.test(line.clean),
  )
  const stipendHit = fundingLines.find(({ line }) => /\bstipend\b/i.test(line.clean))
  // Absence of a tuition line is not evidence that tuition is not covered.
  const tuitionCovered = tuitionHit ? true : null
  const stipendPresent =
    monthlyStipend !== null ||
    fundingLines.some(({ line }) => /\bstipend\b/i.test(line.clean))
  const hasLivingBenefit = otherBenefits.some((benefit) =>
    /stipend|maintenance|allowance|per annum|per month/i.test(benefit),
  )
  let fundingType: "fully-funded" | "stipend" | "tuition" | "partial" | "unknown" = "unknown"
  if (tuitionCovered && (stipendPresent || hasLivingBenefit)) fundingType = "fully-funded"
  else if (tuitionCovered) fundingType = "tuition"
  else if (stipendPresent) fundingType = "stipend"
  let fundingQuote: { page: Observation; raw: string } | null = tuitionHit
    ? { page: tuitionHit.page, raw: tuitionHit.line.raw }
    : stipendHit
      ? { page: stipendHit.page, raw: stipendHit.line.raw }
      : benefitItems[0]
        ? { page: benefitItems[0].page, raw: benefitItems[0].raw }
        : null
  if (fundingType !== "unknown" && fundingQuote) {
    evidence.add(fundingQuote.page, "funding.type", fundingType, fundingQuote.raw)
  }
  if (tuitionCovered !== null && tuitionHit) {
    evidence.add(tuitionHit.page, "funding.tuitionCovered", tuitionCovered, tuitionHit.line.raw)
  }

  // Cycle status: explicit wording only.
  let status: "open" | "closed" | null = null
  let statusQuote: QuoteHit | null = null
  let statusLine: string | null = null
  for (const page of pages) {
    for (const line of page.lines) {
      if (isClosedLine(line.clean)) {
        status = "closed"
        statusQuote = { page: page.page, raw: line.raw }
        statusLine = line.clean
        break
      }
      if (isOpenLine(line.clean)) {
        status = "open"
        statusQuote = { page: page.page, raw: line.raw }
        statusLine = line.clean
        break
      }
    }
    if (status) break
  }
  if (status && statusQuote) {
    evidence.add(statusQuote.page, "cycles[0].status", status, statusQuote.raw)
  }

  const label = findLabel(pages)
  if (label) {
    evidence.add(label.quote.page, "cycles[0].label", label.label, label.quote.raw)
  }

  const deadline = findDeadline(pages)
  if (deadline) {
    evidence.add(deadline.quote.page, "cycles[0].dates.deadline", deadline.iso, deadline.quote.raw)
  }

  // Apply URL: only a real https link, and only while the cycle is open.
  // A page that gives a future deadline without an "open" sentence is open by
  // its dates; a page that never mentions dates or status is not assumed open.
  const openByDeadline =
    status === null && deadline !== null && deadline.iso >= ctx.today
  let applyUrl: string | null = null
  if (status === "open" || openByDeadline) {
    const howTo = pageByName(pages, ["how-to-apply"])
    const found = findUrlIn(howTo) ?? findUrlIn(mainParsed)
    if (found) {
      applyUrl = found.url
      evidence.add(
        howTo?.page ?? mainPage,
        "cycles[0].apply.url",
        applyUrl,
        found.raw,
      )
    }
  }

  const guide = buildGuide(pages, statusLine)
  const steps = guide.steps.map((item) => item.value)
  const documents = guide.documents.map((item) => item.value)
  const tips = guide.tips.map((item) => item.value)
  if (guide.steps.length > 0) {
    evidence.add(guide.steps[0]!.page, "guide.steps", steps, guide.steps[0]!.raw)
  }
  if (guide.documents.length > 0) {
    evidence.add(guide.documents[0]!.page, "guide.documents", documents, guide.documents[0]!.raw)
  }
  if (guide.tips.length > 0) {
    evidence.add(guide.tips[0]!.page, "guide.tips", tips, guide.tips[0]!.raw)
  }

  const draft = makeDraft({
    title,
    provider,
    providerType: "gov",
    country: "Pakistan",
    fundedLevels,
    applicantStages: stages,
    eligibility: {
      nationalities,
      ageMax: age.value,
      minDegree,
      englishTest: null,
      experienceYears: null,
      other: other.values,
    },
    funding: {
      type: fundingType,
      tuitionCovered,
      monthlyStipend,
      currency,
      otherBenefits,
    },
    guide: { steps, documents, tips, timeline: [] },
    cycles: [
      {
        label: label?.label ?? null,
        status,
        dates: {
          opens: null,
          deadline: deadline?.iso ?? null,
          resultsDate: null,
          studyStart: null,
        },
        apply: { url: applyUrl, portalName: null, fee: null },
      },
    ],
  })

  return { draft, support: evidence.list() }
}

export const hecScraper: Scraper = {
  id: "hec",
  hosts: [HOST],
  async scrape(ctx) {
    const main = ctx.pages.find((page) => {
      const url = page.finalUrl || page.url
      return (
        /(?:^|\.)hec\.gov\.pk$/i.test(hostOf(url)) &&
        /\/scholarshipsgrants\/.+\/Pages\/default\.aspx/i.test(url)
      )
    })
    if (!main) return null
    return buildHec(main, ctx)
  },
}
