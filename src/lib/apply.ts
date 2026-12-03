import { formatDate } from "./format"
import type { Cycle } from "./schema"

/**
 * Apply is shown only for a live cycle with a real application URL. A closed
 * cycle or a missing URL never gets the button.
 */
export function canApply(cycle: Cycle): boolean {
  return (
    (cycle.status === "open" || cycle.status === "upcoming") &&
    cycle.apply.url !== null
  )
}

/**
 * Why Apply is not shown. The page states the reason instead of rendering a
 * dead button, so the reader is never left guessing.
 */
export function applyReason(cycle: Cycle): string {
  if (cycle.status === "closed" || cycle.status === "archived") {
    return "Applications are closed for this cycle."
  }
  if (cycle.apply.url === null) {
    return "No application link listed — check official page."
  }
  return ""
}

export interface ApplySummary {
  /** The answer-first value: what a student can do right now. */
  answer: string
  /** The line under it, in plain words. */
  note: string
}

/**
 * The Apply answer for the summary and the cycle panel. An upcoming cycle
 * names the day it opens; it never reads "Open now" just because the provider
 * published a link.
 */
export function applySummary(cycle: Cycle): ApplySummary {
  if (cycle.status === "closed" || cycle.status === "archived") {
    return { answer: "Closed", note: "No applications this cycle" }
  }
  if (cycle.status === "upcoming") {
    return {
      answer:
        cycle.dates.opens === null ? "Not open yet" : `Opens ${formatDate(cycle.dates.opens)}`,
      note:
        cycle.apply.url === null
          ? applyReason(cycle)
          : "Apply on the official portal when it opens",
    }
  }
  if (canApply(cycle)) {
    return { answer: "Open now", note: "Apply on the official portal" }
  }
  // The cycle is open but no apply link is recorded. "Not open" would be a
  // false statement about the cycle, so name the missing fact instead.
  return { answer: "No apply link", note: applyReason(cycle) }
}
