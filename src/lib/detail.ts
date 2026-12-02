import { studyLevelLabel } from './format'
import type { Program } from './schema'

export interface EligibilityRow {
  label: string
  value: string
}

/**
 * Requirement facts that the provider actually stated, in reading order.
 * A missing fact is omitted rather than printed as "Not listed": absence in
 * the source is not a requirement.
 */
export function buildEligibilityRows(
  eligibility: Program['eligibility'],
): EligibilityRow[] {
  const rows: EligibilityRow[] = []

  if (eligibility.ageMax !== null) {
    rows.push({ label: 'Maximum age', value: `${eligibility.ageMax} or under` })
  }
  if (eligibility.minDegree !== null) {
    rows.push({ label: 'Minimum degree', value: studyLevelLabel(eligibility.minDegree) })
  }
  if (eligibility.minMarks !== null && eligibility.minMarks.trim() !== '') {
    rows.push({ label: 'Minimum marks', value: eligibility.minMarks })
  }
  if (eligibility.englishTest !== null && eligibility.englishTest.trim() !== '') {
    rows.push({ label: 'English test', value: eligibility.englishTest })
  }
  if (eligibility.experienceYears !== null) {
    const years = eligibility.experienceYears
    rows.push({ label: 'Experience', value: `${years} ${years === 1 ? 'year' : 'years'}` })
  }

  return rows
}

/**
 * Keep the trust surface small when the AI returns a very long field list.
 * The hidden remainder stays available rather than being silently dropped.
 */
export function summarizeFields(
  fields: string[],
  limit = 6,
): { visible: string[]; hidden: string[] } {
  return {
    visible: fields.slice(0, limit),
    hidden: fields.slice(limit),
  }
}

/** Whether any part of the guide has something to render. */
export function hasGuideContent(guide: Program['guide']): boolean {
  return (
    guide.steps.length > 0 ||
    guide.documents.length > 0 ||
    guide.tips.length > 0 ||
    guide.timeline.length > 0
  )
}
