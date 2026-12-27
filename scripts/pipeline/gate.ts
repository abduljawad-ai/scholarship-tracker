// The quote gate. One rule, applied wherever a fact enters a draft: the exact
// quote must appear on the page the fact cites (normalized for typography), and
// a structured value with no surviving fact is cleared. The loop, the verifier
// and the single-pass engine all call this module.
import { cleanGuideList, sanitizeCycleDates } from "./clean"
import { hasClosing, hasDate, hasOpening, hasRange, hasResult, hasStart } from "./scan"
import { quoteAppearsIn } from "./text"
import type { Observation, ProgramDraft, SupportFact } from "./agent/types"

export type DateField = "opens" | "deadline" | "resultsDate" | "studyStart"

/**
 * A date quote must describe the event the field names. A deadline is the
 * close of the application window, never its opening; an opening date is not a
 * deadline. Results and study start are neither, unless the sentence names
 * them too, so a combined sentence survives.
 *
 * Measured against all 33 recorded date support facts: 0 rejected, including
 * "Commencement of studies: 13 September 2026" and "hear the outcome ... by
 * July 2027". It does reject an "applications are open starting ..." sentence
 * offered as a deadline.
 */
export function dateQuoteFitsField(field: DateField, quote: string): boolean {
  const closing = hasClosing(quote)
  const opening = hasOpening(quote)
  const range = hasRange(quote)
  if (field === "deadline") {
    // A key-date table row such as "Pre-Application Form Open 15 December
    // 2026" names a single date for the form, not an opening sentence.
    const singleFormOpen =
      /\bpre[- ]application form (?:is )?open\b/i.test(quote) && hasDate(quote)
    return closing || range || singleFormOpen || !opening
  }
  if (field === "opens") return opening || range || !closing
  if (!closing && !opening) return true
  return field === "resultsDate" ? hasResult(quote) : hasStart(quote)
}

/** Keep only facts whose quote appears on the cited page. */
export function supportedFacts(
  support: SupportFact[],
  pages: Map<string, Observation>,
): SupportFact[] {
  return support.filter((fact) => {
    const page = pages.get(fact.sourceUrl)
    if (!page) return false
    return quoteAppearsIn(fact.quote, page.text)
  })
}

/** Drop structured values that no surviving fact supports. */
export function stripUnsupported(draft: ProgramDraft, support: SupportFact[]): ProgramDraft {
  const supported = new Set(support.map((fact) => fact.field))
  const quotesByField = new Map<string, string[]>()
  for (const fact of support) {
    const quotes = quotesByField.get(fact.field) ?? []
    quotes.push(fact.quote)
    quotesByField.set(fact.field, quotes)
  }
  const cycles = draft.cycles.map((cycle, index) => {
    const dates = { ...cycle.dates }
    for (const field of ["opens", "deadline", "resultsDate", "studyStart"] as const) {
      if (dates[field] === null) continue
      const path = `cycles[${index}].dates.${field}`
      if (!supported.has(path)) {
        dates[field] = null
        continue
      }
      // A supported date can still be the wrong kind of date. An opening
      // sentence offered as a deadline is the failure the quote gate cannot
      // see: the words are on the page, they simply do not close anything.
      const quotes = quotesByField.get(path) ?? []
      if (!quotes.some((quote) => dateQuoteFitsField(field, quote))) dates[field] = null
    }
    const ordered = sanitizeCycleDates(dates)
    dates.opens = ordered.opens
    dates.deadline = ordered.deadline
    dates.resultsDate = ordered.resultsDate
    dates.studyStart = ordered.studyStart
    const apply = { ...cycle.apply }
    if (apply.url !== null && !supported.has(`cycles[${index}].apply.url`)) {
      apply.url = null
      apply.portalName = null
      apply.fee = null
    }
    return { ...cycle, dates, apply }
  })
  // A guide list survives only when the model supplied a support fact for it.
  // The prompt asks for one per non-empty list; this makes the rule structural
  // instead of trusting the model to remember it.
  const guide = { ...draft.guide }
  for (const key of ["steps", "documents", "tips", "timeline"] as const) {
    if (guide[key].length > 0 && !supported.has(`guide.${key}`)) guide[key] = []
    else if (guide[key].length > 0) guide[key] = cleanGuideList(key, guide[key])
  }
  return { ...draft, cycles, guide }
}

export interface GateResult {
  draft: ProgramDraft | null
  support: SupportFact[]
  /** Support facts removed because their quote was not on the cited page. */
  dropped: number
}

/** Gate a draft and its support facts in one step. */
export function gateDraft(
  draft: ProgramDraft | null,
  support: SupportFact[],
  pages: Map<string, Observation>,
): GateResult {
  const kept = supportedFacts(support, pages)
  return {
    draft: draft ? stripUnsupported(draft, kept) : null,
    support: kept,
    dropped: support.length - kept.length,
  }
}
