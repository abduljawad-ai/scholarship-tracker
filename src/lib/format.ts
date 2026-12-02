import type { FundingType, StudyLevel } from "./constants"

const DATE_FORMATTER = new Intl.DateTimeFormat("en-GB", {
  day: "2-digit",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
})

export function formatDate(iso: string): string {
  const d = new Date(iso + "T00:00:00Z")
  return DATE_FORMATTER.format(d)
}

/**
 * A cycle either lists a deadline or it does not. There is no per-fact
 * verification label any more, so a missing date is the only missing state.
 */
export function formatDeadline(deadline: string | null): string {
  return deadline === null ? "Not listed" : formatDate(deadline)
}

export function daysUntil(iso: string, now: Date): number {
  const target = new Date(iso + "T00:00:00Z").getTime()
  const nowMidnight = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
  return Math.round((target - nowMidnight) / 86_400_000)
}

const FUNDING_LABELS: Record<FundingType, string> = {
  "fully-funded": "Fully funded",
  stipend: "Stipend",
  tuition: "Tuition covered",
  partial: "Partial funding",
  unknown: "Not confirmed",
}

export function fundingLabel(type: FundingType): string {
  return FUNDING_LABELS[type]
}

const STUDY_LEVEL_LABELS: Record<StudyLevel, string> = {
  "grade-1": "Grade 1",
  "grade-2": "Grade 2",
  "grade-3": "Grade 3",
  "grade-4": "Grade 4",
  "grade-5": "Grade 5",
  "grade-6": "Grade 6",
  "grade-7": "Grade 7",
  "grade-8": "Grade 8",
  matric: "Matric",
  intermediate: "Intermediate",
  bachelor: "Bachelor's",
  master: "Master's",
  phd: "PhD",
}

/** Human-readable name for a funded or current study level. */
export function studyLevelLabel(level: StudyLevel): string {
  return STUDY_LEVEL_LABELS[level]
}

export function formatMoney(amount: number, currency: string): string {
  try {
    return new Intl.NumberFormat("en-GB", {
      style: "currency",
      currency,
      maximumFractionDigits: 0,
    }).format(amount)
  } catch {
    return `${currency} ${amount.toLocaleString("en-GB")}`
  }
}