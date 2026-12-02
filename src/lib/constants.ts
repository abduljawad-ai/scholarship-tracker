export const APP_NAME = "Scholarship Tracker"
export const PUBLIC_REPO_URL = "https://github.com/abduljawad-ai/scholarship-tracker"

/** School grades 1-8 each get their own level, so a scholarship can name the exact class. */
export const PRIMARY_GRADES = ["grade-1", "grade-2", "grade-3", "grade-4", "grade-5"] as const
export const MIDDLE_GRADES = ["grade-6", "grade-7", "grade-8"] as const
export const SCHOOL_GRADES = [...PRIMARY_GRADES, ...MIDDLE_GRADES] as const

export const STUDY_LEVELS = [
  ...SCHOOL_GRADES,
  "matric",
  "intermediate",
  "bachelor",
  "master",
  "phd",
] as const
export type StudyLevel = (typeof STUDY_LEVELS)[number]

/** Grouped for the filter UI: each group stays small enough to scan. */
export const STUDY_LEVEL_GROUPS: ReadonlyArray<{
  label: string
  levels: ReadonlyArray<StudyLevel>
}> = [
  { label: "Primary school", levels: PRIMARY_GRADES },
  { label: "Middle school", levels: MIDDLE_GRADES },
  { label: "High school", levels: ["matric", "intermediate"] },
  { label: "Higher education", levels: ["bachelor", "master", "phd"] },
]

/** The stage a visitor is assumed to be in before they choose one. */
export const DEFAULT_CURRENT_LEVEL: StudyLevel = "bachelor"

export const VERIFICATION_STATUSES = ["verified", "provisional", "unverified"] as const
export type VerificationStatus = (typeof VERIFICATION_STATUSES)[number]

export const CYCLE_STATUSES = ["open", "upcoming", "closed", "archived"] as const
export type CycleStatus = (typeof CYCLE_STATUSES)[number]

export const PROVIDER_TYPES = ["gov", "university", "foundation", "org"] as const
export type ProviderType = (typeof PROVIDER_TYPES)[number]

export const FUNDING_TYPES = ["fully-funded", "stipend", "tuition", "partial", "unknown"] as const
export type FundingType = (typeof FUNDING_TYPES)[number]

export const SOURCE_TYPES = ["official-page", "official-pdf", "official-facebook", "aggregator"] as const
export type SourceType = (typeof SOURCE_TYPES)[number]
