import type { FundingType } from "./constants"
import { STUDY_LEVELS, type StudyLevel } from "./constants"
import type { Program, Lead } from "./schema"
import { isActive, latestClosedCycle, nextCycle } from "./selectors"
import { evaluateEligibility, pakistanExcluded } from "./eligibility"

/** A cycle state a reader can filter on. "unknown" is a lead, never a program. */
export type IndexCycleStatus = "open" | "upcoming" | "closed" | "unknown"

/** The home feed's fixed group order: open → upcoming → unverified → closed. */
export type FeedGroup = "open" | "upcoming" | "unverified" | "closed"

/** The facets a reader can narrow by. Every one is multi-select. */
export type CycleFilter = Exclude<IndexCycleStatus, "unknown">
export type TrustFilter = "verified" | "unverified"
export type FundingFilter = "fully" | "tuition" | "stipend" | "partial" | "unknown"

export interface FilterState {
  query: string
  /** OR within the facet: a program matches when it carries any chosen level. */
  levels: StudyLevel[]
  /** OR within the facet. Empty means "every country". */
  countries: string[]
  /** OR within the facet. Empty means "every cycle state". */
  cycles: CycleFilter[]
  /** OR within the facet. Empty means "every trust tier". */
  trust: TrustFilter[]
  /** OR within the facet. Empty means "every funding type". */
  funding: FundingFilter[]
  currentLevel: StudyLevel | "none"
  eligibleOnly: boolean
  sort: IndexSort
}

export const EMPTY_FILTERS: FilterState = {
  query: "",
  levels: [],
  countries: [],
  cycles: [],
  trust: [],
  funding: [],
  currentLevel: "none",
  eligibleOnly: false,
  sort: "newest",
}

/** How many facets carry at least one choice. Drives the trigger's count badge. */
export function activeFilterCount(filters: FilterState): number {
  let n = 0
  if (filters.levels.length > 0) n += 1
  if (filters.countries.length > 0) n += 1
  if (filters.cycles.length > 0) n += 1
  if (filters.trust.length > 0) n += 1
  if (filters.funding.length > 0) n += 1
  if (filters.eligibleOnly) n += 1
  return n
}

export interface ProgramIndexEntry {
  programId: string
  slug: string
  title: string
  provider: string
  country: string
  fundedLevels: StudyLevel[]
  applicantStages: StudyLevel[]
  nextDeadline: string | null
  /** When the selected cycle opens, if the provider lists it. */
  opens: string | null
  fundingType: FundingType
  fundingVerified: boolean
  fundingScore: number
  status: "active" | "archived"
  firstSeen: string
  likelyEligibleFor: StudyLevel[]
  /** Latest `lastVerified` across the program's sources, or null. */
  lastChecked: string | null
  /** How many pages the program cites. */
  sourceCount: number
  /** "program" for a researched listing, "lead" for an unconfirmed pointer. */
  kind: "program" | "lead"
  /** "verified" for an official-source listing, "unverified" for a reported one. */
  verification: "verified" | "unverified"
  /**
   * The state of the selected cycle (the one a student can act on). A program
   * with any live cycle is still `status: "active"`; this field keeps Open and
   * Upcoming apart, so the card never collapses them into "Active".
   */
  cycleStatus: IndexCycleStatus
  /** True when the nationality list excludes Pakistan. */
  pakistanExcluded: boolean
  /** Lead source URL, set only for kind === "lead". */
  sourceUrl?: string
}

/**
 * The subset of an index entry the browser actually reads. The island is
 * built from this, so adding a field to ProgramIndexEntry does not silently
 * grow every page.
 */
export const CLIENT_INDEX_FIELDS = [
  "programId",
  "title",
  "provider",
  "country",
  "fundedLevels",
  "nextDeadline",
  "fundingType",
  "fundingScore",
  "status",
  "firstSeen",
  "likelyEligibleFor",
  "kind",
  "verification",
  "cycleStatus",
] as const

export type ClientIndexEntry = Pick<
  ProgramIndexEntry,
  (typeof CLIENT_INDEX_FIELDS)[number]
>

export function toClientIndexEntry(entry: ProgramIndexEntry): ClientIndexEntry {
  return Object.fromEntries(
    CLIENT_INDEX_FIELDS.map((field) => [field, entry[field]]),
  ) as ClientIndexEntry
}

/** Maps a funding facet choice onto the stored funding type. */
const FUNDING_TO_TYPE: Record<FundingFilter, FundingType> = {
  fully: "fully-funded",
  tuition: "tuition",
  stipend: "stipend",
  partial: "partial",
  unknown: "unknown",
}

function matchesFunding(type: FundingType, choices: FundingFilter[]): boolean {
  return choices.some((choice) => FUNDING_TO_TYPE[choice] === type)
}

const FUNDING_SCORE: Record<FundingType, number> = {
  "fully-funded": 3,
  stipend: 2,
  tuition: 1,
  partial: 0.5,
  unknown: 0,
}

export function toIndexEntry(program: Program): ProgramIndexEntry {
  const liveCycle = nextCycle(program)
  // An archived program still has a real cycle. Reading only the live cycle
  // made every archive card claim it had no source and no deadline.
  const cycle = liveCycle ?? latestClosedCycle(program)

  const nextDeadline = cycle ? cycle.dates.deadline : null
  const opens = cycle ? cycle.dates.opens : null

  // The selected cycle decides the card's state. `status` stays the coarse
  // active/archived flag the filters and archive use.
  const cycleStatus: IndexCycleStatus = liveCycle
    ? liveCycle.status === "open"
      ? "open"
      : "upcoming"
    : cycle
      ? "closed"
      : "unknown"

  // The new model has no per-fact evidence, so the programme-level funding
  // type is what we know. "unknown" is the only not-confirmed state.
  const fundingType = program.funding.type
  const fundingVerified = fundingType !== "unknown"
  const status: "active" | "archived" = isActive(program) ? "active" : "archived"

  // Eligibility is only a claim about a cycle someone can still apply for.
  let likelyEligibleFor: StudyLevel[] = []
  if (liveCycle) {
    const levels: StudyLevel[] = []
    for (const level of STUDY_LEVELS) {
      const result = evaluateEligibility(program, liveCycle, {
        currentLevel: level,
        nationality: "PK",
      })
      if (result.likelyEligible) levels.push(level)
    }
    likelyEligibleFor = levels
  }

  const sources = program.sources ?? []
  const lastChecked = sources
    .map((source) => source.lastVerified)
    .sort()
    .at(-1) ?? null

  return {
    programId: program.programId,
    slug: program.programId,
    title: program.title,
    provider: program.provider,
    country: program.country,
    fundedLevels: program.fundedLevels,
    applicantStages: program.applicantStages,
    nextDeadline,
    opens,
    fundingType,
    fundingVerified,
    fundingScore: FUNDING_SCORE[fundingType],
    status,
    firstSeen: program.firstSeen,
    likelyEligibleFor,
    lastChecked,
    sourceCount: sources.length,
    kind: "program",
    verification: program.verification,
    cycleStatus,
    pakistanExcluded: pakistanExcluded(program),
  }
}

/**
 * A lead is a pointer, not a fact: kind "lead", cycleStatus "unknown" (we have
 * not confirmed open/closed). It carries no deadline and no funding. `status`
 * is "archived" so it sorts after active programs but `feedGroup` keeps it in
 * the unverified group, away from checked scholarships.
 */
export function toIndexEntryFromLead(lead: Lead): ProgramIndexEntry {
  return {
    programId: lead.leadId,
    slug: lead.leadId,
    title: lead.title,
    provider: lead.provider,
    country: lead.country ?? "Not confirmed",
    fundedLevels: [],
    applicantStages: [],
    nextDeadline: null,
    opens: null,
    fundingType: "unknown",
    fundingVerified: false,
    fundingScore: 0,
    status: "archived",
    firstSeen: lead.firstSeenAt,
    likelyEligibleFor: [],
    lastChecked: lead.lastChecked,
    sourceCount: 1,
    kind: "lead",
    verification: "unverified",
    cycleStatus: "unknown",
    pakistanExcluded: false,
    sourceUrl: lead.sourceUrl,
  }
}

export function matchesQuery(entry: ClientIndexEntry, query: string): boolean {
  const q = query.trim().toLowerCase()
  if (q === "") return true
  const haystack = [
    entry.title,
    entry.provider,
    entry.country,
    ...entry.fundedLevels,
  ].map((s) => s.toLowerCase())
  return haystack.some((s) => s.includes(q))
}

export function filterIndex<T extends ClientIndexEntry>(
  entries: T[],
  filters: FilterState,
): T[] {
  const result: T[] = []

  for (const entry of entries) {
    if (!matchesQuery(entry, filters.query)) continue

    // Every facet is OR inside, AND across. An empty facet is "no opinion".
    if (filters.levels.length > 0 && !filters.levels.some((l) => entry.fundedLevels.includes(l))) {
      continue
    }
    if (filters.countries.length > 0 && !filters.countries.includes(entry.country)) continue
    if (filters.trust.length > 0 && !filters.trust.includes(entry.verification)) continue
    if (filters.funding.length > 0 && !matchesFunding(entry.fundingType, filters.funding)) {
      continue
    }

    // A cycle filter is a statement about a cycle a student can act on, so it
    // only applies to verified listings. A reported listing has no published
    // cycle state and is never swept into Open or Closed.
    if (filters.cycles.length > 0) {
      if (entry.verification !== "verified") continue
      if (!filters.cycles.includes(entry.cycleStatus as CycleFilter)) continue
    }

    if (filters.eligibleOnly && filters.currentLevel !== "none") {
      if (entry.status !== "active") continue
      if (!entry.likelyEligibleFor.includes(filters.currentLevel)) continue
    }

    result.push(entry)
  }

  return result
}

export type IndexSort = "newest" | "best-funded" | "deadline" | "name"

export const INDEX_SORTS: readonly IndexSort[] = [
  "newest",
  "best-funded",
  "deadline",
  "name",
]

const CYCLE_VALUES: readonly CycleFilter[] = ["open", "upcoming", "closed"]
const TRUST_VALUES: readonly TrustFilter[] = ["verified", "unverified"]
const FUNDING_VALUES: readonly FundingFilter[] = [
  "fully",
  "tuition",
  "stipend",
  "partial",
  "unknown",
]

function isOneOf<T extends string>(value: string, allowed: readonly T[]): value is T {
  return (allowed as readonly string[]).includes(value)
}

function splitList(value: string | null): string[] {
  if (value === null) return []
  return value
    .split(",")
    .map((part) => part.trim())
    .filter((part) => part !== "")
}

/**
 * The one codec for filter state. The panel, the chips, the URL and the tests
 * all go through it, so a shared link can never mean something different from
 * what the reader sees. Unknown values are dropped rather than trusted.
 */
export function filtersFromParams(params: URLSearchParams): FilterState {
  const levels = splitList(params.get("level")).filter((level) =>
    isOneOf(level, STUDY_LEVELS),
  ) as StudyLevel[]
  const countries = splitList(params.get("country"))
  const cycles = splitList(params.get("cycle")).filter((cycle) =>
    isOneOf(cycle, CYCLE_VALUES),
  ) as CycleFilter[]
  const trust = splitList(params.get("trust")).filter((tier) =>
    isOneOf(tier, TRUST_VALUES),
  ) as TrustFilter[]
  const funding = splitList(params.get("funding")).filter((type) =>
    isOneOf(type, FUNDING_VALUES),
  ) as FundingFilter[]
  const sortParam = params.get("sort")
  const currentParam = params.get("current")

  return {
    query: params.get("q") ?? "",
    levels,
    countries,
    cycles,
    trust,
    funding,
    currentLevel:
      currentParam !== null && isOneOf(currentParam, STUDY_LEVELS) ? currentParam : "none",
    eligibleOnly: params.get("eligible") === "1",
    sort: isOneOf(sortParam ?? "", INDEX_SORTS) ? (sortParam as IndexSort) : "newest",
  }
}

export function filtersToParams(filters: FilterState): URLSearchParams {
  const params = new URLSearchParams()
  if (filters.query.trim() !== "") params.set("q", filters.query.trim())
  if (filters.levels.length > 0) params.set("level", filters.levels.join(","))
  if (filters.countries.length > 0) params.set("country", filters.countries.join(","))
  if (filters.cycles.length > 0) params.set("cycle", filters.cycles.join(","))
  if (filters.trust.length > 0) params.set("trust", filters.trust.join(","))
  if (filters.funding.length > 0) params.set("funding", filters.funding.join(","))
  if (filters.currentLevel !== "none") params.set("current", filters.currentLevel)
  if (filters.eligibleOnly) params.set("eligible", "1")
  if (filters.sort !== "newest") params.set("sort", filters.sort)
  return params
}

export function sortIndex<T extends ClientIndexEntry>(
  entries: T[],
  sort: IndexSort,
): T[] {
  const copy = [...entries]
  if (sort === "newest") {
    copy.sort((a, b) => {
      if (a.firstSeen === b.firstSeen) return 0
      return a.firstSeen < b.firstSeen ? 1 : -1
    })
  } else if (sort === "best-funded") {
    copy.sort((a, b) => {
      if (a.fundingScore === b.fundingScore) return 0
      return a.fundingScore < b.fundingScore ? 1 : -1
    })
  } else if (sort === "name") {
    copy.sort((a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: "base" }))
  } else {
    copy.sort((a, b) => {
      if (a.nextDeadline === null && b.nextDeadline === null) return 0
      if (a.nextDeadline === null) return 1
      if (b.nextDeadline === null) return -1
      if (a.nextDeadline === b.nextDeadline) return 0
      return a.nextDeadline < b.nextDeadline ? -1 : 1
    })
  }
  return copy
}

/**
 * The home feed's group. Trust outranks the cycle: a reported listing is
 * always "unverified", never dressed as an open or upcoming scholarship.
 */
export function feedGroup(entry: ClientIndexEntry): FeedGroup {
  if (entry.kind === "lead" || entry.verification === "unverified") return "unverified"
  if (entry.cycleStatus === "open") return "open"
  if (entry.cycleStatus === "upcoming") return "upcoming"
  return "closed"
}

const GROUP_RANK: Record<FeedGroup, number> = {
  open: 0,
  upcoming: 1,
  unverified: 2,
  closed: 3,
}

/**
 * Sort within the fixed group order (open → upcoming → unverified → closed).
 * The chosen sort applies inside each group, so a client re-sort never mixes
 * the groups.
 */
export function sortGrouped<T extends ClientIndexEntry>(
  entries: T[],
  sort: IndexSort,
): T[] {
  const groups: T[][] = [[], [], [], []]
  for (const entry of entries) groups[GROUP_RANK[feedGroup(entry)]]!.push(entry)
  return groups.flatMap((group) => sortIndex(group, sort))
}
