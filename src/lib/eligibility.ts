// Pure eligibility heuristics — no DOM, no clock, no data loading.
import type { StudyLevel } from "./constants"
import type { Cycle, Program } from "./schema"

const NEXT_LEVEL: Record<StudyLevel, StudyLevel[]> = {
  "grade-1": ["grade-2"],
  "grade-2": ["grade-3"],
  "grade-3": ["grade-4"],
  "grade-4": ["grade-5"],
  "grade-5": ["grade-6"],
  "grade-6": ["grade-7"],
  "grade-7": ["grade-8"],
  "grade-8": ["matric"],
  matric: ["intermediate"],
  intermediate: ["bachelor"],
  bachelor: ["master"],
  master: ["phd"],
  phd: ["phd"],
}

/**
 * The study stages a student at `current` should look at next.
 * UI mapping only — eligibility does NOT use this (a stage match must be an
 * exact `applicantStages` hit on the current level).
 */
export function stagesForCurrentLevel(current: StudyLevel): StudyLevel[] {
  return NEXT_LEVEL[current]
}

/**
 * A program whose published nationality list is closed and does not include
 * Pakistan. An empty list is not an exclusion; it is unknown.
 */
export function pakistanExcluded(program: Program): boolean {
  const nationalities = program.eligibility.nationalities
  if (nationalities.length === 0) return false
  return !nationalities.some(nationalityAllowsPakistan)
}

export interface EligibilityInput {
  currentLevel: StudyLevel
  nationality: "PK"
  age?: number
}

export interface EligibilityResult {
  likelyEligible: boolean
  reasons: string[]
}

/**
 * A citizenship restriction written in `other` when `nationalities` is empty.
 * It counts only when it cannot be read as open to Pakistan or to
 * international students, so an unknown list never becomes a false claim.
 */
const CITIZENSHIP_RULE = /\b(?:citizen|citizens|national|nationals|resident|residents)\s+of\b/i
const OPEN_WORDING = /\b(?:pakistan|international|worldwide|global|any country|all countries)\b/i

/**
 * Values that mean a nationality list is not a closed list. A list carrying
 * one of these never excludes Pakistan, even when PK is not spelled out.
 */
const GLOBAL_NATIONALITY_VALUES = new Set([
  "any",
  "all",
  "global",
  "worldwide",
  "international",
  "all-nationalities",
  "all countries",
  "every country",
  "any country",
  "all nationalities",
  "any nationality",
  // Broad groups that include Pakistan: not a closed country list.
  "non-eu",
  "non-eea",
])

function nationalityAllowsPakistan(value: string): boolean {
  const trimmed = value.trim().toLowerCase()
  if (trimmed === "") return false
  if (GLOBAL_NATIONALITY_VALUES.has(trimmed)) return true
  return /\b(?:pk|pak|pakistan|pakistani)\b/i.test(trimmed)
}

function otherRestrictionExcludesPakistan(other: string[]): boolean {
  for (const rule of other) {
    if (!CITIZENSHIP_RULE.test(rule)) continue
    if (OPEN_WORDING.test(rule)) continue
    return true
  }
  return false
}

/**
 * Conservative eligibility check against a program's declared rules.
 * Returns every applicable reason; `likelyEligible` is true only when no
 * rule fails. Pure and status-driven — no wall clock.
 */
export function evaluateEligibility(
  program: Program,
  cycle: Cycle,
  input: EligibilityInput,
): EligibilityResult {
  const reasons: string[] = []
  let eligible = true

  // A reported listing has not been checked against an official page, so it
  // can never carry a "Likely eligible" claim.
  if (program.verification !== "verified") {
    eligible = false
    reasons.push("Listing is not verified yet")
  }

  const levelMatches = program.applicantStages.includes(input.currentLevel)
  if (!levelMatches) {
    eligible = false
    reasons.push("Your study level does not match this program")
  }

  const nationalities = program.eligibility.nationalities
  const nationalityOk = !pakistanExcluded(program)
  if (!nationalityOk) {
    eligible = false
    reasons.push("Not open to your nationality")
  } else if (
    nationalities.length === 0 &&
    otherRestrictionExcludesPakistan(program.eligibility.other)
  ) {
    // Empty `nationalities` is not proof of "open to everyone": Chevening
    // SIDS states its restriction in `other`. Unknown is not a yes.
    eligible = false
    reasons.push("Nationality restriction is not confirmed for Pakistan")
  }

  const ageMax = program.eligibility.ageMax
  if (input.age === undefined) {
    reasons.push("Age limit not checked")
  } else if (ageMax !== null && input.age > ageMax) {
    eligible = false
    reasons.push("Over the age limit")
  }

  if (cycle.status !== "open" && cycle.status !== "upcoming") {
    eligible = false
    reasons.push("This cycle is closed")
  }

  return { likelyEligible: eligible, reasons }
}
