// A deterministic shortlist of the sentences on a page that can carry a date.
//
// The packer keeps windows around keywords and drops everything between them,
// so a date in a table row, a footer, or an early paragraph never reaches the
// model. This scan reads the whole page instead. It never decides what a date
// means — the model does — and every unit is a verbatim slice of the page, so a
// quote taken from one still passes the gate.

const MONTH =
  "(?:january|february|march|april|may|june|july|august|september|october|november|december|sept|sep|jan|feb|mar|apr|jun|jul|aug|oct|nov|dec)"

/** The date shapes that count as "the page states a date". */
export const DATE_PATTERN = [
  `\\b\\d{1,2}\\s*(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MONTH}\\.?\\s*\\d{4}\\b`,
  `\\b${MONTH}\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?,?\\s+\\d{4}\\b`,
  `\\b\\d{4}-\\d{2}-\\d{2}\\b`,
  `\\b\\d{1,2}[./]\\d{1,2}[./]\\d{2,4}\\b`,
].join("|")

/** Words that mark a closing statement. */
export const CLOSING_PATTERN =
  "\\b(?:deadline|last date|last day|closing date|closes|close on|closed on|apply by|apply before|applications? (?:are |will )?clos\\w*|submission (?:deadline|date)|due date)\\b"

/** Words that mark an opening statement. */
export const OPENING_PATTERN =
  "\\b(?:opens?|opening|application period (?:opens|begins)|applications? (?:are |will )?(?:now )?open)\\b"

/** Words that mark a result or selection announcement. */
export const RESULT_PATTERN =
  "\\b(?:result|outcome|merit|announce|select|shortlist|admit|offer)s?\\b"

/** Word stems that mark the start of study. */
export const START_PATTERN =
  "\\b(?:start|commenc|begin|class|session|semester|term|orientation|arriv|enrol)"

/**
 * Two dates joined by a range word. "From 7 October to 15 December" makes the
 * second date a deadline without ever saying "deadline", which is why the gate
 * must not require the word.
 */
export const RANGE_PATTERN =
  "\\b\\d[^.;]{0,40}?\\s(?:to|until|till|through|thru|–|—|-)\\s[^.;]{0,40}?\\d"

const MAX_UNIT = 600
const WINDOW_BEFORE = 200
const WINDOW_AFTER = 400
const SENTENCE_BREAK = /(?<=[.!?])\s+(?=[A-Z0-9"'“])/

export interface ShortlistUnit {
  /** 1-based position in the shortlist, as shown to the model. */
  index: number
  /** A verbatim slice of the page. Never synthesised. */
  text: string
  hasDate: boolean
  hasClosing: boolean
  hasOpening: boolean
  hasRange: boolean
}

function matches(source: string, value: string): boolean {
  return new RegExp(source, "i").test(value)
}

export function hasDate(value: string): boolean {
  return matches(DATE_PATTERN, value)
}

export function hasClosing(value: string): boolean {
  return matches(CLOSING_PATTERN, value)
}

export function hasOpening(value: string): boolean {
  return matches(OPENING_PATTERN, value)
}

export function hasResult(value: string): boolean {
  return matches(RESULT_PATTERN, value)
}

export function hasStart(value: string): boolean {
  return matches(START_PATTERN, value)
}

export function hasRange(value: string): boolean {
  return matches(RANGE_PATTERN, value)
}

/** Cut a long unit around its first date so the slice stays verbatim. */
function windowAroundDate(unit: string): string {
  if (unit.length <= MAX_UNIT) return unit
  const at = unit.search(new RegExp(DATE_PATTERN, "i"))
  if (at === -1) return unit.slice(0, MAX_UNIT)
  const start = Math.max(0, at - WINDOW_BEFORE)
  return unit.slice(start, Math.min(unit.length, at + WINDOW_AFTER))
}

/**
 * Every sentence or table row on the page that could carry a date, ranked so a
 * closing statement comes first. Capped at `limit`; the caller decides how many
 * characters it can afford.
 */
export function shortlistDates(text: string, limit = 30): ShortlistUnit[] {
  const seen = new Set<string>()
  const units: Array<Omit<ShortlistUnit, "index"> & { rank: number }> = []

  for (const rawLine of text.split("\n")) {
    const line = rawLine.trim()
    if (!line) continue

    // A line with a date is usually a table row or a form field. Splitting it
    // on sentence punctuation breaks it apart, so keep it whole.
    const parts = hasDate(line) ? [line] : line.split(SENTENCE_BREAK)

    for (const part of parts) {
      const body = windowAroundDate(part.trim())
      if (body.length < 8) continue
      const key = body.toLowerCase()
      if (seen.has(key)) continue
      seen.add(key)

      const dated = hasDate(body)
      const closing = hasClosing(body)
      if (!dated && !closing) continue

      const rank = closing && dated ? 0 : dated ? 1 : 2
      units.push({
        text: body,
        hasDate: dated,
        hasClosing: closing,
        hasOpening: hasOpening(body),
        hasRange: hasRange(body),
        rank,
      })
    }
  }

  return units
    .sort((a, b) => a.rank - b.rank)
    .slice(0, Math.max(0, limit))
    .map(({ rank: _rank, ...unit }, index) => ({ ...unit, index: index + 1 }))
}

/** Render the shortlist for a prompt. Kept here so the wording cannot drift. */
export function renderShortlist(units: ShortlistUnit[]): string {
  return units.map((unit) => `[${unit.index}] ${unit.text}`).join("\n")
}

export interface ShortlistPage {
  url: string
  text: string
}

function unitRank(unit: ShortlistUnit): number {
  if (unit.hasClosing && unit.hasDate) return 0
  return unit.hasDate ? 1 : 2
}

/**
 * One shortlist across every page a session read, capped at `limit` units.
 * Units that close a dated statement win the cap; a page that only has a
 * closing word ("closing date: 10 December" without a year) still appears.
 * Grouped by page and numbered so the model can name the line it used.
 */
export function buildDateShortlist(pages: ShortlistPage[], limit = 30): string {
  const candidates = pages.flatMap((page, pageIndex) =>
    shortlistDates(page.text, Number.MAX_SAFE_INTEGER).map((unit, unitIndex) => ({
      url: page.url,
      text: unit.text,
      rank: unitRank(unit),
      pageIndex,
      unitIndex,
    })),
  )
  candidates.sort(
    (a, b) => a.rank - b.rank || a.pageIndex - b.pageIndex || a.unitIndex - b.unitIndex,
  )

  const kept = candidates.slice(0, Math.max(0, limit))
  // Read order inside the shortlist: page by page, as the excerpts are listed.
  kept.sort((a, b) => a.pageIndex - b.pageIndex || a.unitIndex - b.unitIndex)

  const groups = new Map<string, string[]>()
  for (const unit of kept) {
    const texts = groups.get(unit.url) ?? []
    texts.push(unit.text)
    groups.set(unit.url, texts)
  }

  let index = 0
  return [...groups]
    .map(
      ([url, texts]) =>
        `--- ${url} ---\n${texts.map((text) => `[${(index += 1)}] ${text}`).join("\n")}`,
    )
    .join("\n\n")
}
