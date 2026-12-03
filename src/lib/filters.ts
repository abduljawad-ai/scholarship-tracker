import type { FundingType } from "./constants"
import { STUDY_LEVELS, type StudyLevel } from "./constants"
import type { Program, Lead } from "./schema"
import { isActive, latestClosedCycle, nextCycle } from "./selectors"
import { evaluateEligibility } from "./eligibility"

/** The state of the one cycle a card shows. "unknown" is a lead, never a program. */
export type IndexCycleStatus = "open" | "upcoming" | "closed" | "unknown"

/** The home feed's fixed group order: open → upcoming → unverified → closed. */
export type FeedGroup = "open" | "upcoming" | "unverified" | "closed"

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
  /** Lead source URL, set only for kind === "lead". */
  sourceUrl?: string
}

export interface FilterState {
  query: string
  level: StudyLevel | "all"
  country?: string | "all"
  currentLevel: StudyLevel | "none"
  eligibleOnly: boolean
  funding: "all" | "fully" | "stipend" | "tuition" | "partial"
  deadlineWindow: "all" | "30" | "90"
  status: "active" | "archived" | "all"
  /** "verified" / "unverified" narrows by the program's verification tier. */
  verification: "all" | "verified" | "unverified"
  /** "open" / "upcoming" narrows by the selected cycle's state. */
  cycleStatus?: "open" | "upcoming"
}

const FUNDING_FILTER: Record<Exclude<FilterState["funding"], "all">, FundingType> = {
  fully: "fully-funded",
  stipend: "stipend",
  tuition: "tuition",
  partial: "partial",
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
    sourceUrl: lead.sourceUrl,
  }
}

export function matchesQuery(entry: ProgramIndexEntry, query: string): boolean {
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

function addDays(dateStr: string, days: number): string {
  const d = new Date(dateStr + "T00:00:00Z")
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

export function filterIndex(
  entries: ProgramIndexEntry[],
  filters: FilterState,
  now: Date,
): ProgramIndexEntry[] {
  const today = now.toISOString().slice(0, 10)
  const result: ProgramIndexEntry[] = []

  for (const entry of entries) {
    if (!matchesQuery(entry, filters.query)) continue
    if (filters.level !== "all" && !entry.fundedLevels.includes(filters.level)) continue
    if (filters.country && filters.country !== "all" && entry.country !== filters.country) continue
    if (filters.status !== "all") {
      // A lead is neither active nor closed; it only ever belongs to the
      // unverified group, so the closed filter must not sweep it in.
      if (entry.kind !== "program") continue
      if (entry.status !== filters.status) continue
    }
    if (filters.cycleStatus && entry.cycleStatus !== filters.cycleStatus) continue
    if (filters.verification !== "all" && entry.verification !== filters.verification) continue
    if (filters.eligibleOnly && filters.currentLevel !== "none") {
      if (entry.status !== "active") continue
      if (!entry.likelyEligibleFor.includes(filters.currentLevel)) continue
    }
    if (filters.funding !== "all" && entry.fundingType !== FUNDING_FILTER[filters.funding]) continue
    if (filters.deadlineWindow !== "all") {
      const n = Number(filters.deadlineWindow)
      if (entry.nextDeadline === null) continue
      const deadline = entry.nextDeadline
      if (deadline < today) continue
      const end = addDays(today, n)
      if (deadline > end) continue
    }
    result.push(entry)
  }

  return result
}

export type IndexSort = "newest" | "best-funded" | "deadline" | "name"

export function sortIndex(
  entries: ProgramIndexEntry[],
  sort: IndexSort,
): ProgramIndexEntry[] {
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
export function feedGroup(entry: ProgramIndexEntry): FeedGroup {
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
export function sortGrouped(
  entries: ProgramIndexEntry[],
  sort: IndexSort,
): ProgramIndexEntry[] {
  const groups: ProgramIndexEntry[][] = [[], [], [], []]
  for (const entry of entries) groups[GROUP_RANK[feedGroup(entry)]]!.push(entry)
  return groups.flatMap((group) => sortIndex(group, sort))
}
