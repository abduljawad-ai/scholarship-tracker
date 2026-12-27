// Build-time view helpers for the v2 design.
//
// The v2 mockups ship a flat client object. The live data is the published
// Program record, so these functions translate one into the values the v2
// markup needs. They are deliberately server-side only: the browser filters
// the server-rendered cards through their data attributes.
import { type FundingType, type ProviderType, type StudyLevel } from './constants'
import { countryFlagCode } from './country'
import { pakistanExcluded } from './eligibility'
import { buildEligibilityRows, fieldLabel, nationalityLabel } from './detail'
import {
  formatDate,
  formatDeadline,
  formatMoney,
  fundingLabel,
  studyLevelLabel,
} from './format'
import type { Cycle, Program } from './schema'
import { latestClosedCycle, nextCycle } from './selectors'

export type CardCycleState = 'open' | 'upcoming' | 'closed'

export type LevelGroup =
  | 'grade-1-5'
  | 'grade-6-8'
  | 'matric-inter'
  | 'bachelors'
  | 'masters-phd'

const LEVEL_GROUPS: ReadonlyArray<{ key: LevelGroup; label: string; levels: StudyLevel[] }> = [
  { key: 'grade-1-5', label: 'Grade 1–5', levels: ['grade-1', 'grade-2', 'grade-3', 'grade-4', 'grade-5'] },
  { key: 'grade-6-8', label: 'Grade 6–8', levels: ['grade-6', 'grade-7', 'grade-8'] },
  { key: 'matric-inter', label: 'Matric / Inter', levels: ['matric', 'intermediate'] },
  { key: 'bachelors', label: "Bachelor's", levels: ['bachelor'] },
  { key: 'masters-phd', label: "Master's / PhD", levels: ['master', 'phd'] },
]

const FUNDING_RANK: Record<FundingType, number> = {
  'fully-funded': 1,
  stipend: 2,
  tuition: 3,
  partial: 4,
  unknown: 5,
}

const PROVIDER_TYPE_LABELS: Record<ProviderType, string> = {
  gov: 'Government provider',
  university: 'University provider',
  foundation: 'Foundation provider',
  org: 'Organisation provider',
}

export function providerInitials(provider: string): string {
  const words = provider.trim().split(/\s+/).filter(Boolean)
  if (words.length >= 2) return (words[0]![0]! + words[1]![0]!).toUpperCase()
  return (words[0] ?? 'ST').slice(0, 2).toUpperCase()
}

export function providerTypeLabel(type: ProviderType): string {
  return PROVIDER_TYPE_LABELS[type]
}

export function flagCode(country: string): string | null {
  return countryFlagCode(country)
}

/** The cycle a reader can act on, or the last closed one for the archive. */
export function primaryCycle(program: Program): Cycle {
  return nextCycle(program) ?? latestClosedCycle(program) ?? program.cycles[0]!
}

export function cycleState(cycle: Cycle): CardCycleState {
  if (cycle.status === 'open') return 'open'
  if (cycle.status === 'upcoming') return 'upcoming'
  return 'closed'
}

export function cycleStatusLabel(cycle: Cycle): string {
  const state = cycleState(cycle)
  if (state === 'open') return 'Open'
  if (state === 'upcoming') return 'Upcoming'
  return 'Closed'
}

export function checkedIso(program: Program): string {
  const dates = program.sources.map((source) => source.lastVerified).sort()
  return dates.at(-1) ?? program.lastUpdated.slice(0, 10)
}

export function checkedLabel(program: Program): string {
  return formatDate(checkedIso(program))
}

export function levelGroupsFor(program: Program): LevelGroup[] {
  const levels = new Set<StudyLevel>([...program.fundedLevels, ...program.applicantStages])
  return LEVEL_GROUPS.filter((group) => group.levels.some((level) => levels.has(level))).map(
    (group) => group.key,
  )
}

export function levelGroupLabel(key: LevelGroup): string {
  return LEVEL_GROUPS.find((group) => group.key === key)?.label ?? key
}

/** The short level label a card shows, never invented when the record is empty. */
export function levelLabel(program: Program): string | null {
  const levels = program.fundedLevels.length > 0 ? program.fundedLevels : program.applicantStages
  if (levels.length === 0) return null
  const groups = new Set(levels.map((level) => groupForLevel(level)))
  if (groups.size === 1) return levelGroupLabel([...groups][0]!)
  return levels.map(studyLevelLabel).join(' / ')
}

function groupForLevel(level: StudyLevel): LevelGroup {
  const group = LEVEL_GROUPS.find((candidate) => candidate.levels.includes(level))
  return group?.key ?? 'masters-phd'
}

export function fundingRank(program: Program): number {
  return FUNDING_RANK[program.funding.type]
}

export function fundingDetail(program: Program): string {
  if (program.funding.type === 'unknown') return 'Check the official page for what is covered'
  const stipend =
    program.funding.monthlyStipend !== null && program.funding.currency !== null
      ? `${formatMoney(program.funding.monthlyStipend, program.funding.currency)} a month`
      : null
  const tuition =
    program.funding.tuitionCovered === true
      ? 'Tuition covered'
      : program.funding.tuitionCovered === false
        ? 'Tuition not covered'
        : null
  const parts = [
    stipend,
    tuition,
    ...program.funding.otherBenefits.slice(0, 1),
  ].filter((part): part is string => part !== null && part !== '')
  return parts.join(' · ') || 'Check the official page for what is covered'
}

export interface DeadlineView {
  iso: string | null
  /** The visible date, or exactly "Not listed". */
  label: string
  /** The one-line note under the date. */
  note: string
  state: CardCycleState
  /** True when the date is unknown and must not read as a countdown. */
  muted: boolean
  /** True when the program's and cycle's date must not become a countdown. */
  excluded: boolean
}

/**
 * An unverified record's reported date is not a fact, so it stays "Not listed".
 * A missing date is never rendered as a date and never becomes a countdown.
 */
export function deadlineView(program: Program, cycle: Cycle, now: Date): DeadlineView {
  const state = cycleState(cycle)
  const excluded = pakistanExcluded(program)
  if (state === 'closed') {
    const closedIso =
      program.verification === 'verified' ? cycle.dates.deadline : null
    return {
      iso: null,
      label: closedIso === null ? 'Closed' : `Closed ${formatDate(closedIso)}`,
      note: 'This cycle has ended.',
      state,
      muted: true,
      excluded,
    }
  }

  const iso = program.verification === 'verified' ? cycle.dates.deadline : null
  if (iso === null) {
    return {
      iso: null,
      label: 'Not listed',
      note: excluded
        ? 'Not open to Pakistani students'
        : state === 'upcoming'
          ? 'Applications are not open yet'
          : 'Check the official page for the deadline',
      state,
      muted: true,
      excluded,
    }
  }

  if (excluded) {
    return {
      iso,
      label: formatDate(iso),
      note: 'Not open to Pakistani students',
      state,
      muted: true,
      excluded,
    }
  }

  const days = daysBetween(iso, now)
  if (state === 'upcoming') {
    return {
      iso,
      label: formatDate(iso),
      note: days <= 0 ? 'Opens today' : `${days} ${days === 1 ? 'day' : 'days'} to opening`,
      state,
      muted: false,
      excluded: false,
    }
  }

  return {
    iso,
    label: formatDate(iso),
    note: days < 0 ? 'Past the deadline' : days === 0 ? 'Due today' : `${days} ${days === 1 ? 'day' : 'days'} left`,
    state,
    muted: false,
    excluded: false,
  }
}

function daysBetween(iso: string, now: Date): number {
  const target = new Date(iso + 'T00:00:00Z').getTime()
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
  return Math.round((target - today) / 86_400_000)
}

export interface EligibilityChip {
  icon: string
  label: string
  detail: string
}

/** Chips built only from facts the provider stated. Missing facts are omitted. */
export function eligibilityChips(program: Program, now: Date): EligibilityChip[] {
  void now
  const chips: EligibilityChip[] = []

  const level = levelLabel(program)
  if (level !== null) {
    chips.push({ icon: 'graduation', label: level, detail: `Study level: ${level}` })
  }

  chips.push({
    icon: 'cash',
    label: fundingLabel(program.funding.type),
    detail:
      program.funding.type === 'unknown'
        ? 'The provider page does not confirm the funding amount'
        : fundingDetail(program),
  })

  const nationalities = program.eligibility.nationalities
    .map(nationalityLabel)
    .filter((value) => value !== '')
  if (nationalities.length === 1) {
    chips.push({
      icon: 'user-check',
      label: `Open to ${nationalities[0]}`,
      detail: `Nationality: ${nationalities[0]}`,
    })
  } else if (nationalities.length > 1) {
    chips.push({
      icon: 'user-check',
      label: `Open to ${nationalities.length} nationalities`,
      detail: nationalities.join(', '),
    })
  }

  if (program.eligibility.ageMax !== null) {
    chips.push({
      icon: 'clock',
      label: `Age ${program.eligibility.ageMax} or under`,
      detail: `Maximum age ${program.eligibility.ageMax}`,
    })
  }
  if (program.eligibility.minDegree !== null) {
    chips.push({
      icon: 'graduation',
      label: `Minimum ${studyLevelLabel(program.eligibility.minDegree)}`,
      detail: `You need at least a ${studyLevelLabel(program.eligibility.minDegree)}`,
    })
  }
  if (program.eligibility.minMarks !== null && program.eligibility.minMarks.trim() !== '') {
    chips.push({
      icon: 'check-circle',
      label: `${program.eligibility.minMarks} minimum`,
      detail: `Minimum marks: ${program.eligibility.minMarks}`,
    })
  }
  if (program.eligibility.englishTest !== null && program.eligibility.englishTest.trim() !== '') {
    chips.push({
      icon: 'document',
      label: program.eligibility.englishTest,
      detail: `English test: ${program.eligibility.englishTest}`,
    })
  }
  if (program.eligibility.experienceYears !== null) {
    const years = program.eligibility.experienceYears
    chips.push({
      icon: 'clock',
      label: `${years} ${years === 1 ? 'year' : 'years'} experience`,
      detail: `At least ${years} ${years === 1 ? 'year' : 'years'} of experience`,
    })
  }
  for (const item of program.eligibility.other.slice(0, 2)) {
    const trimmed = item.replace(/\.$/, '').trim()
    if (trimmed === '') continue
    chips.push({
      icon: 'user-check',
      label: trimmed,
      detail: trimmed,
    })
  }

  return chips
}

export interface CardView {
  program: Program
  cycle: Cycle
  state: CardCycleState
  statusLabel: string
  levelLabel: string | null
  levelGroups: LevelGroup[]
  fundingLabel: string
  fundingDetail: string
  fundingRank: number
  deadline: DeadlineView
  checkedIso: string
  checkedLabel: string
  flagCode: string | null
  initials: string
  sourceCount: number
  documentCount: number
  chips: EligibilityChip[]
  verified: boolean
  country: string
  providerType: string
  addedOrder: number
}

export function toCardView(program: Program, now: Date): CardView {
  const cycle = primaryCycle(program)
  return {
    program,
    cycle,
    state: cycleState(cycle),
    statusLabel: cycleStatusLabel(cycle),
    levelLabel: levelLabel(program),
    levelGroups: levelGroupsFor(program),
    fundingLabel: fundingLabel(program.funding.type),
    fundingDetail: fundingDetail(program),
    fundingRank: fundingRank(program),
    deadline: deadlineView(program, cycle, now),
    checkedIso: checkedIso(program),
    checkedLabel: checkedLabel(program),
    flagCode: countryFlagCode(program.country),
    initials: providerInitials(program.provider),
    sourceCount: program.sources.length,
    documentCount: program.guide.documents.length,
    chips: eligibilityChips(program, now),
    verified: program.verification === 'verified',
    country: program.country,
    providerType: providerTypeLabel(program.providerType),
    addedOrder: Date.parse(program.firstSeen),
  }
}

/** The two answers a listing summary leads with, after the deadline. */
export function fundingAnswer(program: Program): { answer: string; note: string } {
  if (program.funding.type === 'unknown') {
    return { answer: 'Not confirmed', note: 'Check the official page for what is covered' }
  }
  const stipend =
    program.funding.monthlyStipend !== null && program.funding.currency !== null
      ? `${formatMoney(program.funding.monthlyStipend, program.funding.currency)} a month`
      : null
  return {
    answer: stipend ?? fundingLabel(program.funding.type),
    note: fundingDetail(program),
  }
}

export interface EligibilityRowView {
  label: string
  value: string
}

/** Rows for the eligibility card. A missing fact is omitted, never "Not listed". */
export function eligibilityRows(program: Program): EligibilityRowView[] {
  const rows: EligibilityRowView[] = []

  const nationalities = program.eligibility.nationalities
    .map(nationalityLabel)
    .filter((value) => value !== '')
  if (nationalities.length > 0) {
    rows.push({ label: 'Nationality', value: `Open to ${nationalities.join(', ')}` })
  }
  if (program.applicantStages.length > 0) {
    rows.push({
      label: 'Applying from',
      value: program.applicantStages.map(studyLevelLabel).join(' / '),
    })
  }
  if (program.fundedLevels.length > 0) {
    rows.push({
      label: 'Award level',
      value: program.fundedLevels.map(studyLevelLabel).join(' / '),
    })
  }
  if (program.fields.length > 0) {
    rows.push({ label: 'Fields of study', value: program.fields.map(fieldLabel).join(', ') })
  }
  for (const row of buildEligibilityRows(program.eligibility)) {
    rows.push(row)
  }

  return rows
}

export function stipendLabel(program: Program): string | null {
  if (program.funding.monthlyStipend === null || program.funding.currency === null) return null
  return `${formatMoney(program.funding.monthlyStipend, program.funding.currency)} a month`
}

export function lastUpdatedLabel(program: Program): string {
  return formatDate(program.lastUpdated.slice(0, 10))
}

export function deadlineLabel(program: Program, cycle: Cycle): string {
  if (cycleState(cycle) === 'closed') return 'Not listed'
  if (program.verification !== 'verified') return 'Not listed'
  return formatDeadline(cycle.dates.deadline)
}
