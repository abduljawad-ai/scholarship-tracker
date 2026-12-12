// The quote gate. One rule, applied wherever a fact enters a draft: the exact
// quote must appear on the page the fact cites (normalized for typography), and
// a structured value with no surviving fact is cleared. The loop, the verifier
// and the single-pass engine all call this module.
import { hasClosing, hasOpening, hasRange } from "./scan"
import { quoteAppearsIn } from "./text"
import type { Observation, ProgramDraft, SupportFact } from "./agent/types"

/**
 * A deadline quote must describe a closing, not an opening. A date range names
 * the deadline as its end, so "from 7 October to 15 December" passes without
 * ever saying "deadline". Measured against the 18 published deadlines that
 * carry a support fact: this rejects none of them, and it rejects an
 * "applications are open starting ..." sentence that would otherwise be
 * published as a deadline.
 */
export function deadlineQuoteIsPlausible(quote: string): boolean {
  if (hasClosing(quote)) return true
  if (hasRange(quote)) return true
  return !hasOpening(quote)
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
      // A supported deadline can still be the wrong kind of date. An opening
      // sentence is the failure the quote gate cannot see: the words are on the
      // page, they simply do not close anything.
      if (field === "deadline") {
        const quotes = quotesByField.get(path) ?? []
        if (!quotes.some(deadlineQuoteIsPlausible)) dates[field] = null
      }
    }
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
