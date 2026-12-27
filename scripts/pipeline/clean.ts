// Publication hygiene shared by the gate, the publisher and the data repair
// script. Each rule removes a value that cannot be true or meaningful on the
// official page, never a value that is merely inconvenient.
import { statusForCycle } from "../../src/lib/cycle-status"
import type { Cycle } from "../../src/lib/schema"

export type GuideKey = "steps" | "documents" | "tips" | "timeline"

const GENERIC_LABELS = new Set([
  "current",
  "current-cycle",
  "current cycle",
  "general",
  "general-cycle",
  "general cycle",
  "annual",
  "annual-cycle",
  "annual cycle",
  "next",
  "next-cycle",
  "next cycle",
  "ongoing",
  "unknown",
  "upcoming",
])

const PLACEHOLDER_GUIDE: Record<GuideKey, Set<string>> = {
  steps: new Set([
    "apply",
    "apply now",
    "how to apply",
    "steps",
    "application steps",
    "application process",
  ]),
  documents: new Set([
    "documents",
    "required documents",
    "supporting documents",
    "documents required",
  ]),
  tips: new Set(["tips", "advice", "important", "note"]),
  timeline: new Set([
    "timeline",
    "key dates",
    "important dates",
    "dates",
    "application timeline",
  ]),
}

function labelKey(label: string): string {
  return label.trim().toLowerCase().replace(/\s+/g, " ")
}

export function isGenericCycleLabel(label: string): boolean {
  return GENERIC_LABELS.has(labelKey(label))
}

function hasAnyDate(cycle: Cycle): boolean {
  return Object.values(cycle.dates).some((date) => date !== null)
}

export function isEmptyCycle(cycle: Cycle): boolean {
  return !hasAnyDate(cycle) && cycle.apply.url === null
}

function cycleYear(cycle: Cycle): number {
  const hit = /(?:19|20)\d{2}/.exec(cycle.label) ?? /^((?:19|20)\d{2})/.exec(cycle.cycleId)
  return hit ? Number(hit[0]) : 0
}

function betterEmptyCycle(a: Cycle, b: Cycle): Cycle {
  const aGeneric = isGenericCycleLabel(a.label)
  const bGeneric = isGenericCycleLabel(b.label)
  if (aGeneric !== bGeneric) return aGeneric ? b : a
  return cycleYear(b) > cycleYear(a) ? b : a
}

/**
 * A cycle timeline is chronological by definition. A results date before the
 * deadline or a study start before the deadline is a misread date, not a fact.
 * Clear the later field instead of publishing an impossible sequence.
 */
export function sanitizeCycleDates(dates: Cycle["dates"]): Cycle["dates"] {
  const next = { ...dates }
  const ordered = (first: string | null, second: string | null): boolean =>
    first === null || second === null || second >= first
  if (!ordered(next.opens, next.deadline)) next.deadline = null
  if (!ordered(next.opens, next.resultsDate)) next.resultsDate = null
  if (!ordered(next.deadline, next.resultsDate)) next.resultsDate = null
  if (!ordered(next.opens, next.studyStart)) next.studyStart = null
  if (!ordered(next.deadline, next.studyStart)) next.studyStart = null
  if (!ordered(next.resultsDate, next.studyStart)) next.studyStart = null
  return next
}

function cyclePayloadKey(cycle: Cycle): string {
  return JSON.stringify({ dates: cycle.dates, apply: cycle.apply })
}

/**
 * Keep cycles honest and distinct.
 * - impossible dates are cleared first;
 * - empty cycle cards disappear beside a real cycle (one is kept if all empty);
 * - an apply URL parked on a generic empty cycle moves to a dated cycle;
 * - cycles with the same date range and apply block collapse to one.
 * Statuses are re-derived against `today` at the end.
 */
export function cleanCycles(cycles: Cycle[], today: string): Cycle[] {
  const sanitized = cycles.map((cycle) => ({
    ...cycle,
    dates: sanitizeCycleDates(cycle.dates),
  }))

  const currentYear = Number(today.slice(0, 4))
  // An empty cycle is a placeholder unless it is a future intake or an
  // explicit status; old undated cycles are not history.
  const meaningful = sanitized.filter(
    (cycle) =>
      !isEmptyCycle(cycle) ||
      (cycleYear(cycle) > currentYear && !isGenericCycleLabel(cycle.label)),
  )
  let kept = meaningful
  if (kept.length === 0 && sanitized.length > 0) {
    let best = sanitized[0]!
    for (const cycle of sanitized.slice(1)) {
      if (betterEmptyCycle(cycle, best) === cycle) best = cycle
    }
    kept = [best]
  }

  // A generic cycle carrying only the apply URL is a holder for that URL, not
  // a second intake. Move the URL to a cycle with real dates.
  const dated = kept.filter((cycle) => hasAnyDate(cycle))
  const genericHolders = kept.filter(
    (cycle) => !hasAnyDate(cycle) && cycle.apply.url !== null && isGenericCycleLabel(cycle.label),
  )
  if (dated.length > 0 && genericHolders.length > 0) {
    const target = dated.find((cycle) => cycle.apply.url === null) ?? dated[dated.length - 1]!
    const holder = genericHolders[0]!
    if (target.apply.url === null) {
      target.apply = { ...holder.apply }
      kept = kept.filter((cycle) => cycle !== holder)
    }
  }

  const seen = new Set<string>()
  const unique: Cycle[] = []
  for (const cycle of kept) {
    const key = cyclePayloadKey(cycle)
    if (seen.has(key)) continue
    seen.add(key)
    unique.push(cycle)
  }

  return unique.map((cycle) => {
    // An undated cycle whose year is already past is not upcoming.
    const staleUndated =
      !hasAnyDate(cycle) &&
      cycleYear(cycle) > 0 &&
      cycleYear(cycle) < currentYear &&
      cycle.status !== "archived"
    return {
      ...cycle,
      status: staleUndated ? "closed" : statusForCycle(cycle, today),
    }
  })
}

/** Drop section headings a model copied into a guide list as if they were facts. */
export function cleanGuideList(key: GuideKey, items: string[]): string[] {
  const placeholders = PLACEHOLDER_GUIDE[key]
  const seen = new Set<string>()
  const kept: string[] = []
  for (const raw of items) {
    const item = raw.trim()
    if (item.length === 0) continue
    const keyValue = item.replace(/[:.]+$/, "").trim().toLowerCase()
    if (placeholders.has(keyValue)) continue
    if (seen.has(item.toLowerCase())) continue
    seen.add(item.toLowerCase())
    kept.push(item)
  }
  return kept
}
