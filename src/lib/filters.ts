import type { FundingType } from "./constants"
import { STUDY_LEVELS, type StudyLevel } from "./constants"
import type { Program, Lead } from "./schema"
import { isActive, latestClosedCycle, nextCycle } from "./selectors"
import { evaluateEligibility } from "./eligibility"

export interface ProgramIndexEntry {
  programId: string
  slug: string
  title: string
  provider: string
  country: string
  fundedLevels: StudyLevel[]
  applicantStages: StudyLevel[]
  nextDeadline: string | null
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
  /** Lifecycle for grouping/labels; "unknown" for an unchecked lead. */
  lifecycle: "active" | "closed" | "unknown"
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
    lifecycle: status === "active" ? "active" : "closed",
  }
}

/**
 * A lead is a pointer, not a fact: kind "lead", lifecycle "unknown" (we have not
 * confirmed open/closed). It carries no deadline and no funding. `status` is
 * "archived" so it sorts after active programs but is grouped separately by
 * `kind` in the home feed.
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
    lifecycle: "unknown",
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
    if (filters.status !== "all" && entry.status !== filters.status) continue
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

/** Group order for the unified home feed: active, then leads, then closed. */
function groupRank(entry: ProgramIndexEntry): number {
  if (entry.kind === "lead") return 1
  return entry.lifecycle === "active" ? 0 : 2
}

/**
 * Sort within the fixed group order (active → unconfirmed → closed). The chosen
 * sort applies inside each group, so a client re-sort never mixes the groups.
 */
export function sortGrouped(
  entries: ProgramIndexEntry[],
  sort: IndexSort,
): ProgramIndexEntry[] {
  const groups: ProgramIndexEntry[][] = [[], [], []]
  for (const entry of entries) groups[groupRank(entry)]!.push(entry)
  return groups.flatMap((group) => sortIndex(group, sort))
}
