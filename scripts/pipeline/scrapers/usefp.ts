// USEFP scholarship pages (usefp.org/.cfm). The pages share one layout: a
// "Current Status" / "Deadline" block, a notice modal that ends with a
// "Close" line, then the scholarship's own main content, then "Our Partners:"
// and a separate FAQ. Everything read here comes from the main content after
// the modal, as a verbatim line or sentence from the page.
import type { Observation } from "../agent/types"
import { Evidence } from "./evidence"
import { makeDraft, type ScrapeContext, type ScrapeResult, type Scraper } from "./types"
import {
  levelsIn,
  linesOf,
  parseDateIn,
  sentenceAround,
  type LineHit,
} from "./text"

const HOST = "usefp.org"

const SECTION_HEADINGS =
  /^(?:Cycle|Eligibility Criteria|Ineligibility|How to apply|Our Partners:?|Important Questions|FAQs?|Contact Us)$/i

interface Body {
  lines: LineHit[]
  text: string
}

/** Main content: after the notice modal's Close line, before Our Partners/FAQ. */
function bodyOf(page: Observation, statusIndex: number): Body | null {
  const lines = linesOf(page.text)
  let start = -1
  for (let i = statusIndex + 1; i < lines.length; i += 1) {
    if (/^Close$/i.test(lines[i]!.line)) {
      start = i + 1
      break
    }
  }
  if (start < 0) return null
  let end = lines.length
  for (let i = start; i < lines.length; i += 1) {
    if (/^(?:Our Partners:?|Important Questions)$/i.test(lines[i]!.line)) {
      end = i
      break
    }
  }
  const slice = lines.slice(start, end)
  if (slice.length === 0) return null
  const text = page.text.slice(slice[0]!.index, slice[slice.length - 1]!.end)
  return { lines: slice, text }
}

function sectionAfter(body: Body, heading: RegExp, from = 0): LineHit[] {
  let start = -1
  for (let i = from; i < body.lines.length; i += 1) {
    if (heading.test(body.lines[i]!.line)) {
      start = i
      break
    }
  }
  if (start < 0) return []
  const out: LineHit[] = []
  for (let i = start + 1; i < body.lines.length; i += 1) {
    if (SECTION_HEADINGS.test(body.lines[i]!.line)) break
    out.push(body.lines[i]!)
  }
  return out
}

/** Split a long paragraph into verbatim sentences without breaking abbreviations. */
function sentencesOf(paragraph: string): string[] {
  const guarded = paragraph.replace(
    /\b(?:U\.S|U\.K|M\.Phil|Ph\.D|M\.S|B\.S|M|H|Dr|Mr|Mrs|Ms|St|No|Inc|Ltd)\./g,
    (match) => match.replace(/\./g, "\u0000"),
  )
  return guarded
    .split(/(?<=[.!?])\s+/)
    .map((sentence) => sentence.replace(/\u0000/g, ".").trim())
    .filter((sentence) => sentence.length > 0)
}

/** The lowest completed degree the eligibility lines require, if one is stated. */
function minDegreeFrom(lines: LineHit[]): string | null {
  const has = { bachelor: false, master: false, phd: false }
  for (const { line } of lines) {
    if (/\b(?:four|4)[- ]year\s+bachelor'?s?\b/i.test(line)) has.bachelor = true
    if (
      /\b(?:have|hold|holds|possess|completed|completion of)\b[^.]{0,90}\bbachelor'?s?(?:\s+degree)?\b/i.test(
        line,
      ) ||
      /\b(?:minimum of\s+|at least\s+)?16\s+years?\s+of\s+(?:formal\s+)?education\b/i.test(line)
    ) {
      has.bachelor = true
    }
    if (
      /\b(?:have|hold|holds|possess|completed|completion of)\b[^.]{0,90}\bmaster'?s?(?:\s+degree)?\b/i.test(
        line,
      ) ||
      /\b18\s+years?\s+of\s+(?:formal\s+)?education\b/i.test(line)
    ) {
      has.master = true
    }
    if (
      /\b(?:have|hold|holds|possess|completed|completion of)\b[^.]{0,90}\b(?:ph\.?\s?d|doctorate|doctoral)\b/i.test(
        line,
      )
    ) {
      has.phd = true
    }
  }
  if (has.bachelor) return "bachelor"
  if (has.master) return "master"
  if (has.phd) return "phd"
  return null
}

const SMALL_WORDS = new Set([
  "a",
  "an",
  "and",
  "as",
  "at",
  "by",
  "for",
  "in",
  "of",
  "on",
  "or",
  "the",
  "to",
])

/** Fix a page heading that was typed in sentence case ("... humphrey fellowship"). */
function titleCase(raw: string): string {
  const words = raw.trim().split(/\s+/)
  return words
    .map((word, index) => {
      if (/[A-Z]/.test(word.slice(1)) || /^[A-Z]{2,}$/.test(word)) return word
      if (/^[([{]/.test(word)) return word.charAt(0) + word.slice(1).toUpperCase() + word.slice(1)
      if (/^[A-Z]/.test(word) && index > 0) return word
      const lower = word.toLowerCase()
      if (index > 0 && SMALL_WORDS.has(lower.replace(/[^\p{L}]/gu, ""))) {
        return word.toLowerCase()
      }
      return word.charAt(0).toUpperCase() + word.slice(1)
    })
    .join(" ")
}

function titleFor(lines: LineHit[], statusIndex: number): string | null {
  const before = statusIndex > 0 ? lines[statusIndex - 1]!.line : ""
  if (!before || before.length > 140) return null
  if (/^(?:deadline|current status)$/i.test(before)) return null
  return titleCase(before)
}

/** Degree levels the applicant must already hold, from eligibility lines only. */
function stagesRequired(lines: LineHit[]): string[] {
  const stages = new Set<string>()
  for (const { line } of lines) {
    if (/\b(?:currently enrolled|currently studying|enrolled in a college or university|students?\s+(?:currently\s+)?enrolled)\b/i.test(line)) {
      stages.add("bachelor")
    }
    if (
      /\b(?:have|hold|hold at least|possess|completed|completion of|minimum of|at least|will have)\b[^.]{0,100}\b(?:ph\.?\s?d|doctorate|doctoral)\b/i.test(
        line,
      ) ||
      /\bph\.?\s?d\b[^.]{0,60}\b(?:degree|applicants?|program)\b/i.test(line)
    ) {
      if (/\b(?:master'?s?|m\.?\s?phil|ms|mphil)\b/i.test(line) && !/\b(?:four|4)[- ]year bachelor/i.test(line)) {
        stages.add("master")
      } else if (/\bph\.?\s?d\b/i.test(line)) {
        stages.add("master")
      }
    }
    if (
      /\b(?:have|hold|hold at least|possess|completed|completion of|minimum of|at least|will have)\b[^.]{0,100}\b(?:master'?s?|m\.?\s?phil|ms)\b/i.test(
        line,
      )
    ) {
      stages.add("master")
    }
    if (
      /\b(?:have|hold|hold at least|possess|completed|completion of|minimum of|at least|will have)\b[^.]{0,100}\b(?:bachelor'?s?|bs\b|undergraduate|four[- ]year)\b/i.test(
        line,
      ) ||
      /\b(?:four|4)[- ]year bachelor'?s?\b/i.test(line) ||
      /\b1[46]\s+years?\s+of\s+(?:formal\s+)?education\b/i.test(line) ||
      /\b1[46](?:th)?\s+year\s+of\s+formal\s+education\b/i.test(line) ||
      /\b(?:second|2nd)\s+year\s+of\s+(?:bachelor|undergraduate)/i.test(line) ||
      /\b(?:minimum of\s+)?16 years of (?:formal )?education\b/i.test(line) ||
      /\b14th\s+year\s+of\s+formal\s+education\b/i.test(line)
    ) {
      stages.add("bachelor")
    }
    if (/\b18 years of (?:formal )?education\b/i.test(line)) stages.add("master")
    if (/\bbachelor'?s?\s+and\s+(?:a\s+)?master'?s?\b/i.test(line)) stages.add("master")
  }
  return ["matric", "intermediate", "bachelor", "master", "phd"].filter((level) => stages.has(level))
}

function fundedLevelsFrom(title: string, body: Body): { levels: string[]; quote: string }[] {
  const found = new Map<string, string>()
  for (const level of levelsIn(title)) found.set(level, title)
  for (const hit of body.lines) {
    const sentence = hit.line
    if (!/\b(?:funds?|scholarship|grant|award|sponsor|covers?|provides?)\b/i.test(sentence)) continue
    // A sentence about a requirement or the applicant's existing degree names
    // the applicant's stage, not the award's level.
    if (
      /\b(?:must|have|hold|possess|minimum|eligible|eligibility|applicants?|candidates?)\b/i.test(
        sentence,
      )
    ) {
      continue
    }
    for (const level of levelsIn(sentence)) {
      if (!found.has(level)) found.set(level, sentence)
    }
  }
  const order = ["matric", "intermediate", "bachelor", "master", "phd"]
  return order
    .filter((level) => found.has(level))
    .map((level) => ({ levels: [level], quote: found.get(level)! }))
}

function ageLimit(lines: LineHit[]): { value: number; quote: string } | null {
  const found = new Map<number, { value: number; quote: string }>()
  const patterns: RegExp[] = [
    /\bbetween\s+(\d{1,2})\s*(?:and|[-–])\s*(\d{1,2})\s*years?\s*(?:old|of age)?\b/gi,
    /\b(\d{1,2})\s*[-–]\s*(\d{1,2})\s*years?\s+(?:old|of age)\b/gi,
  ]
  for (const line of lines) {
    for (const re of patterns) {
      for (const m of line.line.matchAll(re)) {
        if (m.index === undefined) continue
        const value = Number(m[2])
        if (value >= 10 && value <= 60) {
          found.set(value, {
            value,
            quote: sentenceAround(line.line, m.index, m[0].length),
          })
        }
      }
    }
    const maxRe =
      /\b(?:maximum age(?: limit)?|age limit|not\s+(?:be\s+)?(?:more|older)\s+than|must\s+not\s+(?:be\s+)?(?:over|older than)|up to the age of)\b[^.\n]{0,40}?\b(\d{1,2})\b/i
    const max = line.line.match(maxRe)
    if (max && max.index !== undefined) {
      found.set(Number(max[1]), {
        value: Number(max[1]),
        quote: sentenceAround(line.line, max.index, max[0].length),
      })
    }
  }
  if (found.size !== 1) return null
  const hit = [...found.values()][0]!
  if (hit.value < 10 || hit.value > 60) return null
  return hit
}

const NUMBER_WORDS: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
}

/** Sentences that name a single required years-of-experience value. */
function experienceYears(body: Body): { value: number; quote: string } | null {
  for (const line of body.lines) {
    const sentences = line.line.split(/(?<=[.!?])\s+/)
    for (const sentence of sentences) {
      if (/\b(?:except|if|conditional|preferred?|desirable|strongly)\b/i.test(sentence)) continue
      if (/\b\d{1,2}\s*[-–]\s*\d{1,2}\s*years?\b[^.]{0,60}\b(?:experience|work|professional|teaching)/i.test(sentence)) {
        continue
      }
      const numeric = sentence.match(
        /\b(?:at least\s+|minimum of\s+)?(\d{1,2})(?:\+)?\s*years?\s*(?:of\s+)?(?:progressively responsible\s+)?(?:professional\s+|work\s+|classroom\s+|teaching\s+)?(?:work\s+|teaching\s+)?experience\b/i,
      )
      if (numeric && numeric.index !== undefined) {
        return { value: Number(numeric[1]), quote: sentence.trim() }
      }
      const word = sentence.match(
        /\b(?:at least\s+|minimum of\s+)?(one|two|three|four|five|six|seven|eight|nine|ten)\s+years?\b[^.\n]{0,60}\b(?:experience|teaching|work|professional)\b/i,
      )
      if (word && word.index !== undefined) {
        const value = NUMBER_WORDS[word[1]!.toLowerCase()]
        if (value) return { value, quote: sentence.trim() }
      }
    }
  }
  return null
}

function englishTests(text: string): { value: string; quote: string } | null {
  const re = /\b(IELTS|TOEFL(?:\s*(?:iBT|ITP|PBT))?|Duolingo(?:\s+English\s+Test)?|PTE)\b/g
  const names: string[] = []
  for (const m of text.matchAll(re)) {
    const name = m[1]!.replace(/\s+/g, " ").trim()
    if (!names.some((existing) => existing.toLowerCase().split(/[\s/]/)[0] === name.toLowerCase().split(/[\s/]/)[0])) {
      names.push(name)
    }
  }
  if (names.length === 0) return null
  const required = text.match(
    /\b(?:(?:is|are|will be)\s+required\s+to\s+(?:take|provide|submit)|must\s+(?:take|provide|submit)|requires?\s+(?:a\s+)?)\b[^.\n]{0,90}\b(?:IELTS|TOEFL|Duolingo|PTE)\b/i,
  )
  let index = required?.index
  let length = required?.[0].length ?? 0
  if (index === undefined) {
    const first = /\b(?:IELTS|TOEFL|Duolingo|PTE)\b/i.exec(text)
    index = first?.index
    length = first?.[0].length ?? 0
  }
  if (index === undefined) return null
  const quote = sentenceAround(text, index, length)
  if (/\bnot\s+(?:be\s+)?required\b/i.test(quote)) return null
  return { value: names.join(", "), quote }
}

function cleanBenefit(part: string): string {
  const trimmed = part
    .trim()
    .replace(/^including\s+/i, "")
    .replace(/^(?:a|an|the)\s+/i, "")
    .replace(/\.$/, "")
    .trim()
  if (!trimmed) return ""
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1)
}

function benefitItems(sentence: string): string[] {
  const after = sentence.replace(/^[^:]*:\s*/, "")
  const body = after
    .replace(/^.*?\b(?:includes?|including|funds?|covers?|provides?|offers?)\b\s*/i, "")
    .replace(/\band\s+(?:provides?|offers?|includes?)\b/gi, ",")
  const parts = body
    .replace(/\band\b/gi, ",")
    .split(/[,;]/)
    .map(cleanBenefit)
    .filter((part) => part.length > 2 && part.length < 80)
    .filter((part) =>
      /\b(?:tuition|fees?|stipends?|insurance|airfare|travel|textbooks?|housing|meals?|allowances?|coverage|accommodation|maintenance|grants?)\b/i.test(
        part,
      ),
    )
  return [...new Set(parts)]
}

function buildUsEfp(page: Observation, ctx: ScrapeContext): ScrapeResult | null {
  const lines = linesOf(page.text)
  let statusIndex = -1
  for (let i = 0; i < lines.length; i += 1) {
    if (/^Current Status$/i.test(lines[i]!.line)) {
      statusIndex = i
      break
    }
  }
  if (statusIndex < 0) return null
  const title = titleFor(lines, statusIndex)
  if (!title) return null
  const body = bodyOf(page, statusIndex)
  if (!body) return null

  const evidence = new Evidence([page])
  const titleLine = lines[statusIndex - 1]!.line
  evidence.add(page, "title", title, titleLine)

  const statusValue = lines[statusIndex + 1]?.line ?? ""
  const statusWord = /^closed$/i.test(statusValue)
    ? "closed"
    : /^open$/i.test(statusValue)
      ? "open"
      : null
  let explicit: { status: "open" | "closed"; quote: string } | null = statusWord
    ? { status: statusWord as "open" | "closed", quote: `${lines[statusIndex]!.line}\n${statusValue}` }
    : null

  let deadline: string | null = null
  let deadlineQuote: string | null = null
  let deadlineIndex = -1
  for (let i = statusIndex + 1; i < lines.length; i += 1) {
    if (/^Deadline$/i.test(lines[i]!.line)) {
      deadlineIndex = i
      break
    }
  }
  if (deadlineIndex >= 0) {
    const next = lines[deadlineIndex + 1]
    if (next) {
      const iso = parseDateIn(next.line)
      if (iso) {
        deadline = iso
        deadlineQuote = `${lines[deadlineIndex]!.line}\n${next.line}`
      }
    }
  }
  if (!explicit) {
    const closed = /\b(?:applications?|scholarship|programme|program)\b[^.\n]{0,80}\b(?:closed|no longer accepting)\b/i.exec(body.text)
    if (closed && closed.index !== undefined) {
      explicit = { status: "closed", quote: sentenceAround(body.text, closed.index, closed[0].length) }
    } else {
      const open = /\b(?:applications? (?:are|is) (?:now )?open|open for applications|call for applications)\b/i.exec(body.text)
      if (open && open.index !== undefined) {
        explicit = { status: "open", quote: sentenceAround(body.text, open.index, open[0].length) }
      }
    }
  }

  const eligibilityLines = sectionAfter(body, /^Eligibility Criteria$/i)
  const ineligibilityLines = sectionAfter(body, /^Ineligibility$/i)
  const howToApplyLines = sectionAfter(body, /^How to apply$/i)

  const stages = stagesRequired(eligibilityLines)
  const funded = fundedLevelsFrom(title, body)
  const fundedLevels = ["matric", "intermediate", "bachelor", "master", "phd"].filter((level) =>
    funded.some((entry) => entry.levels.includes(level)),
  )

  const pakistaniLine =
    [...eligibilityLines, ...body.lines].find((hit) => /\bPakistani\b/i.test(hit.line))?.line ?? null
  const openWorld = /\b(?:all over the world|international students?|students? from all countries|worldwide)\b/i.test(
    body.text,
  )
  const nationalities = pakistaniLine || openWorld ? ["PK"] : []
  if (nationalities.length > 0) {
    const quote =
      pakistaniLine ??
      sentenceAround(body.text, Math.max(0, body.text.search(/worldwide|international/i)), 12)
    evidence.add(page, "eligibility.nationalities", nationalities, quote)
  }

  for (const entry of funded) {
    evidence.add(page, "fundedLevels", fundedLevels, entry.quote)
    break
  }

  const english = englishTests(body.text)
  if (english) evidence.add(page, "eligibility.englishTest", english.value, english.quote)

  const age = ageLimit(eligibilityLines)
  if (age) evidence.add(page, "eligibility.ageMax", age.value, age.quote)

  const experience = experienceYears({
    lines: [...eligibilityLines, ...ineligibilityLines],
    text: body.text,
  })
  if (experience) {
    evidence.add(page, "eligibility.experienceYears", experience.value, experience.quote)
  }

  if (stages.length > 0) {
    const quote =
      eligibilityLines.find((hit) => stagesRequired([hit]).length > 0)?.line ??
      eligibilityLines[0]?.line ??
      titleLine
    evidence.add(page, "applicantStages", stages, quote)
  }
  const minDegree = minDegreeFrom(eligibilityLines)

  const other: string[] = []
  for (const hit of [...eligibilityLines, ...ineligibilityLines]) {
    const line = hit.line
    if (line.length < 8 || line.length > 1_200) continue
    if (/^\d+[.)]?\s*$/.test(line)) continue
    const pieces = line.length > 320 ? sentencesOf(line) : [line]
    for (const piece of pieces) {
      if (piece.length < 8 || piece.length > 320) continue
      if (/\b(?:was|were)\s+(?:initiated|launched|established|founded)\b/i.test(piece)) continue
      if (/\bThe first batch of\b/i.test(piece)) continue
      if (other.includes(piece)) continue
      other.push(piece)
      if (other.length >= 14) break
    }
    if (other.length >= 14) break
  }
  if (other.length > 0) {
    evidence.add(page, "eligibility.other", other, other[0]!)
  }

  // Funding: only body sentences that say what the award funds.
  const fundingHits: string[] = []
  for (const hit of body.lines) {
    for (const sentence of hit.line.split(/(?<=[.!?])\s+/)) {
      if (!/\b(?:funds?|covers?|provides?|includes?|grant|scholarship|benefits?)\b/i.test(sentence)) continue
      if (!/\b(?:tuition|fees?|stipends?|insurance|airfare|travel|textbooks?|housing|allowances?|maintenance)\b/i.test(sentence)) {
        continue
      }
      if (/\b(?:not eligible|ineligible|without|not covered|does not cover)\b/i.test(sentence)) continue
      fundingHits.push(sentence.trim())
    }
  }
  let fundingType: "fully-funded" | "partial" | "stipend" | "tuition" | "unknown" = "unknown"
  let tuitionCovered: boolean | null = null
  const otherBenefits: string[] = []
  let fundingQuote: string | null = null
  for (const line of fundingHits) {
    const lower = line.toLowerCase()
    if (/\btuition\b|\bacademic fees\b|\bfees?\b/.test(lower)) tuitionCovered = true
    if (/\bfull(?:y)?[- ]funded\b|\bfull (?:scholarship|funding|grant)\b/.test(lower)) fundingType = "fully-funded"
    if (
      /\b(?:living stipends?|monthly stipends?|maintenance allowance|stipends?)\b/.test(lower) &&
      /\btuition\b|\bfees?\b/.test(lower)
    ) {
      if (fundingType === "unknown") fundingType = "fully-funded"
    }
    if (
      fundingType === "unknown" &&
      /\b(?:living stipends?|monthly stipends?|maintenance allowance)\b/.test(lower) &&
      !/tuition|fee/.test(lower)
    ) {
      fundingType = "stipend"
    }
    const items = benefitItems(line)
    if (items.length >= 2) {
      for (const item of items) {
        if (!otherBenefits.some((existing) => existing.toLowerCase() === item.toLowerCase())) {
          otherBenefits.push(item)
        }
      }
    }
    if (!fundingQuote) fundingQuote = line
  }
  if (fundingType !== "unknown" && fundingQuote) {
    evidence.add(page, "funding.type", fundingType, fundingQuote)
  }
  if (otherBenefits.length > 0 && fundingQuote) {
    evidence.add(page, "funding.otherBenefits", otherBenefits, fundingQuote)
  }

  // Guide: the How to apply section, split into documents and steps. Both
  // lists get one support fact: the first line is the anchor quote.
  const steps: string[] = []
  const documents: string[] = []
  const DOC_RE =
    /\b(?:application form|reference letters?|recommendation letters?|transcripts?|score report|statement of purpose|essay|curriculum vitae|resume|cv\b|passport|photograph|attestation|supporting documents?)\b/i
  for (const hit of howToApplyLines) {
    const line = hit.line
    if (line.length < 8 || line.length > 700) continue
    if (line.endsWith(":")) continue
    const isDocumentItem =
      DOC_RE.test(line) &&
      !/\b(?:must be submitted|will not be accepted|applications? will|incomplete applications?)\b/i.test(line) &&
      !/\b(?:submit|apply|mail|send online)\b/i.test(line)
    if (isDocumentItem) {
      if (documents.length < 10 && !documents.includes(line)) documents.push(line)
    } else if (steps.length < 10 && !steps.includes(line)) {
      steps.push(line)
    }
  }
  if (documents.length > 0) {
    evidence.add(page, "guide.documents", documents, documents[0]!)
  }
  if (steps.length > 0) {
    evidence.add(page, "guide.steps", steps, steps[0]!)
  }

  const cycle: Parameters<typeof makeDraft>[0]["cycles"][number] = {
    label: null,
    status: explicit?.status ?? null,
    dates: { opens: null, deadline, resultsDate: null, studyStart: null },
    apply: { url: null, portalName: null, fee: null },
  }
  if (deadline && deadlineQuote) {
    evidence.add(page, "cycles[0].dates.deadline", deadline, deadlineQuote)
  }
  if (explicit) evidence.add(page, "cycles[0].status", explicit.status, explicit.quote)

  const draft = makeDraft({
    title,
    provider: ctx.seed.provider,
    providerType: "foundation",
    country: "United States",
    fundedLevels,
    applicantStages: stages,
    eligibility: {
      nationalities,
      ageMax: age?.value ?? null,
      minDegree,
      englishTest: english?.value ?? null,
      experienceYears: experience?.value ?? null,
      other,
    },
    funding: {
      type: fundingType,
      tuitionCovered,
      monthlyStipend: null,
      currency: null,
      otherBenefits,
    },
    guide: { steps, documents, tips: [], timeline: [] },
    cycles: [cycle],
  })

  return { draft, support: evidence.list() }
}

function safeHost(url: string): string {
  try {
    return new URL(url).hostname
  } catch {
    return ""
  }
}

export const usefpScraper: Scraper = {
  id: "usefp",
  hosts: [HOST],
  scrape(ctx) {
    const page = ctx.pages.find((candidate) => /(?:^|\.)usefp\.org$/i.test(safeHost(candidate.finalUrl)))
    if (!page) return null
    const result = buildUsEfp(page, ctx)
    return result
  },
}

export { safeHost, sentenceAround }
