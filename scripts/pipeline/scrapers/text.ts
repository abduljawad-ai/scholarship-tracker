// Deterministic text helpers for the site scrapers. Everything here works on
// the page text the engine already has and returns verbatim slices, so a quote
// built here always passes the quote gate.

export interface LineHit {
  line: string
  index: number
  end: number
}

/** Collapse whitespace and strip zero-width characters from one line. */
export function cleanLine(raw: string): string {
  return raw
    .replace(/[\u200B\uFEFF]/g, "")
    .replace(/\s+/g, " ")
    .trim()
}

export interface CleanLine {
  raw: string
  clean: string
}

/** Non-empty cleaned lines, keeping the trimmed raw line for quotes. */
export function cleanLines(text: string): CleanLine[] {
  const out: CleanLine[] = []
  for (const raw of text.split("\n")) {
    const clean = cleanLine(raw)
    if (clean.length > 0) out.push({ raw: raw.trim(), clean })
  }
  return out
}

/** Hostname of a URL, or an empty string. */
export function hostOf(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase()
  } catch {
    return ""
  }
}

/** Non-empty lines with their offsets in the page text. */
export function linesOf(text: string): LineHit[] {
  const out: LineHit[] = []
  let offset = 0
  for (const raw of text.split("\n")) {
    const trimmed = raw.trim()
    if (trimmed.length > 0) {
      const at = text.indexOf(trimmed, offset)
      out.push({ line: trimmed, index: at, end: at + trimmed.length })
    }
    offset += raw.length + 1
  }
  return out
}

/** The first line matching a pattern. */
export function findLine(text: string, re: RegExp): (LineHit & { match: RegExpMatchArray }) | null {
  for (const hit of linesOf(text)) {
    const match = hit.line.match(re)
    if (match) return { ...hit, match }
  }
  return null
}

/** Every line matching a pattern, in page order. */
export function findAllLines(
  text: string,
  re: RegExp,
): Array<LineHit & { match: RegExpMatchArray }> {
  const out: Array<LineHit & { match: RegExpMatchArray }> = []
  for (const hit of linesOf(text)) {
    const match = hit.line.match(re)
    if (match) out.push({ ...hit, match })
  }
  return out
}

/** Index of a line in `linesOf(text)`, or -1. */
export function lineIndex(lines: LineHit[], re: RegExp, from = 0): number {
  for (let i = from; i < lines.length; i += 1) {
    if (re.test(lines[i]!.line)) return i
  }
  return -1
}

/**
 * A verbatim sentence-sized slice around a character index. Never invents
 * text: the returned string is always `text.slice(...)`.
 */
export function sentenceAround(text: string, index: number, length = 0): string {
  let start = text.lastIndexOf("\n", Math.max(0, index - 1)) + 1
  // Split on sentence punctuation only when the line is a long paragraph.
  const lineEndRaw = text.indexOf("\n", index + length)
  const lineEnd = lineEndRaw === -1 ? text.length : lineEndRaw
  const line = text.slice(start, lineEnd).trim()
  if (line.length <= 320) return line

  const before = text.slice(start, index)
  const breaks = [...before.matchAll(/[.!?]\s+/g)]
  const last = breaks[breaks.length - 1]
  if (last && last.index !== undefined) start = start + last.index + last[0].length
  let end = lineEnd
  const after = text.slice(index + length, end)
  const stop = after.match(/[.!?](?=\s|$)/)
  if (stop && stop.index !== undefined) end = index + length + stop.index + 1
  const slice = text.slice(start, end).trim()
  return slice.length > 0 ? slice : line.slice(0, 320)
}

/** The sentence around the first match of a pattern, with offsets. */
export function findSentence(
  text: string,
  re: RegExp,
): { quote: string; match: RegExpMatchArray; index: number } | null {
  const m = re.exec(text)
  if (!m || m.index === undefined) return null
  return { quote: sentenceAround(text, m.index, m[0].length), match: m, index: m.index }
}

const MONTHS: Record<string, number> = {
  january: 1,
  jan: 1,
  february: 2,
  feb: 2,
  march: 3,
  mar: 3,
  april: 4,
  apr: 4,
  may: 5,
  june: 6,
  jun: 6,
  july: 7,
  jul: 7,
  august: 8,
  aug: 8,
  september: 9,
  sep: 9,
  sept: 9,
  october: 10,
  oct: 10,
  november: 11,
  nov: 11,
  december: 12,
  dec: 12,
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

/**
 * A full calendar date inside a larger string, as ISO. Needs a day, a month
 * name and a four-digit year; a month or a year alone is not a date.
 */
export function parseDateIn(input: string): string | null {
  const iso = input.match(/\b(\d{4})-(\d{2})-(\d{2})\b/)
  if (iso) return isoDate(Number(iso[1]), Number(iso[2]), Number(iso[3]))

  const monthFirst = input.match(
    /\b(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept|sep|oct|nov|dec)\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})\b/i,
  )
  if (monthFirst) {
    const month = MONTHS[monthFirst[1]!.toLowerCase()]
    if (month) return isoDate(Number(monthFirst[3]), month, Number(monthFirst[2]))
  }

  const dayFirst = input.match(
    /\b(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept|sep|oct|nov|dec)\.?,?\s+(\d{4})\b/i,
  )
  if (dayFirst) {
    const month = MONTHS[dayFirst[2]!.toLowerCase()]
    if (month) return isoDate(Number(dayFirst[3]), month, Number(dayFirst[1]))
  }

  return null
}

export interface DateRange {
  start: string | null
  end: string | null
}

const MONTH_TOKEN =
  "(?:january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept|sep|oct|nov|dec)"

function monthNumber(token: string): number | null {
  return MONTHS[token.toLowerCase().replace(/\./g, "")] ?? null
}

/**
 * A start and end date from a range on one line. Handles full dates on both
 * sides ("8 Feb 2027 - 24 Feb 2027"), a shared trailing year
 * ("10 January – 20 February 2026"), a same-month day range
 * ("8-24 February 2027"), and a month-first range ("Nov, 1 - Nov, 30 2026").
 * A missing year is only borrowed from the other side of the same range.
 */
export function parseDateRangeIn(input: string): DateRange {
  // Two full dates.
  const full: string[] = []
  const fullRe = new RegExp(
    `\\b(?:${MONTH_TOKEN})\\.?,?\\s+\\d{1,2}(?:st|nd|rd|th)?,?\\s+\\d{4}\\b|\\b\\d{1,2}(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MONTH_TOKEN}\\.?,?\\s+\\d{4}\\b`,
    "gi",
  )
  for (const match of input.matchAll(fullRe)) {
    const iso = parseDateIn(match[0])
    if (iso && !full.includes(iso)) full.push(iso)
  }
  if (full.length >= 2) return { start: full[0]!, end: full[1]! }

  // Day Month – Day Month Year (shared trailing year).
  const sharedYear = input.match(
    new RegExp(
      `\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(${MONTH_TOKEN})\\.?[^\\d]{1,12}(\\d{1,2})(?:st|nd|rd|th)?\\s+(${MONTH_TOKEN})\\.?,?\\s+(\\d{4})\\b`,
      "i",
    ),
  )
  if (sharedYear) {
    const year = Number(sharedYear[5])
    const m1 = monthNumber(sharedYear[2]!)
    const m2 = monthNumber(sharedYear[4]!)
    const start = m1 ? isoDate(year, m1, Number(sharedYear[1])) : null
    const end = m2 ? isoDate(year, m2, Number(sharedYear[3])) : null
    if (start || end) return { start, end }
  }

  // Day1-Day2 Month Year (same month).
  const sameMonth = input.match(
    new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s*[-–—]\\s*(\\d{1,2})(?:st|nd|rd|th)?\\s+(${MONTH_TOKEN})\\.?,?\\s+(\\d{4})\\b`, "i"),
  )
  if (sameMonth) {
    const month = monthNumber(sameMonth[3]!)
    if (month) {
      return {
        start: isoDate(Number(sameMonth[4]), month, Number(sameMonth[1])),
        end: isoDate(Number(sameMonth[4]), month, Number(sameMonth[2])),
      }
    }
  }

  // Month D1 - Month D2 Year (month-first range).
  const monthFirst = input.match(
    new RegExp(
      `\\b(${MONTH_TOKEN})\\.?,?\\s*(\\d{1,2})(?:st|nd|rd|th)?\\s*[-–—]\\s*(${MONTH_TOKEN})\\.?,?\\s*(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})\\b`,
      "i",
    ),
  )
  if (monthFirst) {
    const year = Number(monthFirst[5])
    const m1 = monthNumber(monthFirst[1]!)
    const m2 = monthNumber(monthFirst[3]!)
    const start = m1 ? isoDate(year, m1, Number(monthFirst[2])) : null
    const end = m2 ? isoDate(year, m2, Number(monthFirst[4])) : null
    if (start || end) return { start, end }
  }

  return { start: full[0] ?? null, end: null }
}

/** The first full date in a string, with the sentence that states it. */
export function findDate(
  text: string,
  re: RegExp,
): { iso: string; quote: string; match: RegExpMatchArray } | null {
  const m = re.exec(text)
  if (!m || m.index === undefined) return null
  const iso = parseDateIn(m[0])
  if (!iso) return null
  return { iso, quote: sentenceAround(text, m.index, m[0].length), match: m }
}

/**
 * Explicit status words only. Returns null when the page does not say so in
 * words; the caller leaves the model's neutral default instead of guessing.
 */
export function explicitStatus(
  text: string,
): { status: "open" | "closed"; quote: string } | null {
  const closed =
    /\b(applications?|scholarship|scholarships|programme|program)\b[^.!?\n]{0,80}\b(?:is|are|has|have)?\s*(?:now\s+)?closed\b/i
  const closedAlt =
    /\b(?:closed for (?:applications|award|new scholarship)|no longer (?:accepting|open)|applications? (?:are |were )?(?:now )?closed|application period (?:has )?closed)\b/i
  for (const re of [closed, closedAlt]) {
    const hit = findSentence(text, re)
    if (hit) return { status: "closed", quote: hit.quote }
  }
  const open =
    /\b(?:applications? (?:are|is) (?:now )?(?:open|invited|welcome)|applications? (?:are|is) (?:currently )?being accepted|now open|open for applications|call for applications)\b/i
  const hit = findSentence(text, open)
  if (hit) return { status: "open", quote: hit.quote }
  return null
}

const CURRENCY_BY_TOKEN: Record<string, string> = {
  "rs": "PKR",
  "rs.": "PKR",
  "pkr": "PKR",
  "usd": "USD",
  "us$": "USD",
  "$": "USD",
  "€": "EUR",
  "eur": "EUR",
  "£": "GBP",
  "gbp": "GBP",
}

export interface MoneyMatch {
  amount: number
  currency: string
  quote: string
}

function parseCurrency(token: string): string | null {
  return CURRENCY_BY_TOKEN[token.toLowerCase()] ?? null
}

/**
 * Every explicit "amount per month" statement on the page. Returns all of them
 * so the caller can refuse to guess when two levels carry different rates.
 */
export function monthlyAmounts(text: string): MoneyMatch[] {
  const out: MoneyMatch[] = []
  const re =
    /(RS\.?|PKR|US\$|USD|\$|€|EUR|£|GBP)\s*([\d][\d,]*(?:\.\d+)?)(?:\s*\/-)?\s*(?:per\s+month|a\s+month|\/\s*month|monthly|p\.?\s?m\b)/gi
  for (const m of text.matchAll(re)) {
    if (m.index === undefined) continue
    const currency = parseCurrency(m[1]!)
    const amount = Number(m[2]!.replace(/,/g, ""))
    if (!currency || !Number.isFinite(amount) || amount <= 0) continue
    out.push({ amount, currency, quote: sentenceAround(text, m.index, m[0].length) })
  }
  return out
}

export interface LevelSignals {
  fundedLevels: string[]
  applicantStages: string[]
}

const LEVEL_RULES: Array<{ level: string; re: RegExp }> = [
  { level: "phd", re: /\b(?:ph\.?\s?d|doctorate|doctoral|doctor\s+of\s+philosophy)\b/i },
  { level: "master", re: /\b(?:master'?s?|masters|m\.?\s?phil|mphil|ms\/mphil|ms\b|m\.?s\.?|postgraduate|graduate\s+study)\b/i },
  { level: "bachelor", re: /\b(?:bachelor'?s?|bachelors|undergraduate|bs\b|b\.?s\.?|bs-4|four[- ]year\s+(?:bachelor|degree|undergraduate))\b/i },
  { level: "intermediate", re: /\b(?:intermediate|hssc|f\.?sc|fa\b|fsc|higher\s+secondary|grade\s+1[12]|class\s+(?:xi|xii|11|12)|2nd\s+year)\b/i },
  { level: "matric", re: /\b(?:matric|matriculation|ssc|grade\s+(?:9|10)|class\s+(?:ix|x|9|10))\b/i },
]

/** Levels named by an award sentence. Order is fixed by the scale. */
export function levelsIn(text: string): string[] {
  const out: string[] = []
  for (const rule of LEVEL_RULES) {
    if (rule.re.test(text)) out.push(rule.level)
  }
  return out.reverse()
}

/** Map "grade 3" wording to a specific school level. */
export function gradeLevels(text: string): string[] {
  const out: string[] = []
  for (const m of text.matchAll(/\b(?:grade|class)\s+([1-8]|i{1,3}|iv|v|vi{1,3}|viii)\b/gi)) {
    const roman: Record<string, number> = {
      i: 1,
      ii: 2,
      iii: 3,
      iv: 4,
      v: 5,
      vi: 6,
      vii: 7,
      viii: 8,
    }
    const raw = m[1]!.toLowerCase()
    const n = /^\d+$/.test(raw) ? Number(raw) : roman[raw]
    if (n) out.push(`grade-${n}`)
  }
  return [...new Set(out)]
}
