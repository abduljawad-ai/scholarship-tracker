import type { FundingType } from "./constants"
import { STUDY_LEVELS, type StudyLevel } from "./constants"
import type { Program, Lead, Trust } from "./schema"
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
  deadlineVerified: boolean
  fundingType: FundingType
  fundingVerified: boolean
  fundingScore: number
  status: "active" | "archived"
  firstSeen: string
  likelyEligibleFor: StudyLevel[]
  /** Latest `lastVerified` across the relevant cycle's official sources, or null. */
  lastChecked: string | null
  /** How many official sources the relevant cycle cites. */
  sourceCount: number
  /** Deterministic trust stamp, when the robot assessed this program. */
  trust: Trust | null
  /** "program" for a confirmed listing, "lead" for an unconfirmed pointer. */
  kind: "program" | "lead"
  /** Lifecycle for grouping/labels; "unknown" for an unchecked lead. */
  lifecycle: "active" | "closed" | "unknown"
  /** Trust label word shown on the card. */
  trustLabel: "Verified" | "Provisional" | "Unverified"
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
  /** Trust filter: verified / provisional / unverified. Absent means all. */
  trust?: "all" | "verified" | "provisional" | "unverified"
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
  // An archived program still has a real cycle, with real sources and a real
  // deadline. Reading only the live cycle made every archive card claim it had
  // no official source at all.
  const cycle = liveCycle ?? latestClosedCycle(program)

  let nextDeadline: string | null = null
  let deadlineVerified = false
  if (cycle) {
    const d = cycle.dates.deadline
    if (d !== null) {
      nextDeadline = d
      if (cycle.verification.deadline === "verified") {
        deadlineVerified = true
      }
    }
  }

  const fundingType = program.funding.type
  const fundingVerified = cycle
    ? cycle.evidence.some(
        (item) => item.field === "funding" || item.field.startsWith("funding."),
      )
    : false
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

  // The card's "Checked <date> · N official sources" line reads straight from
  // the relevant cycle's sources. No source dates means no date is shown.
  const lastChecked = cycle
    ? cycle.sources
        .map((source) => source.lastVerified)
        .sort()
        .at(-1) ?? null
    : null
  const sourceCount = cycle ? cycle.sources.length : 0

  return {
    programId: program.programId,
    slug: program.programId,
    title: program.title,
    provider: program.provider,
    country: program.country,
    fundedLevels: program.fundedLevels,
    applicantStages: program.applicantStages,
    nextDeadline,
    deadlineVerified,
    fundingType,
    fundingVerified,
    fundingScore: FUNDING_SCORE[fundingType],
    status,
    firstSeen: program.firstSeen,
    likelyEligibleFor,
    lastChecked,
    sourceCount,
    trust: program.trust ?? null,
    kind: "program",
    lifecycle: status === "active" ? "active" : "closed",
    trustLabel: trustLabelFor(program.trust ?? null, deadlineVerified),
  }
}

function trustLabelFor(trust: Trust | null, deadlineVerified: boolean): "Verified" | "Provisional" | "Unverified" {
  if (trust) {
    if (trust.band === "verified") return "Verified"
    if (trust.band === "provisional") return "Provisional"
    return "Unverified"
  }
  return deadlineVerified ? "Verified" : "Provisional"
}

/**
 * A lead is a pointer, not a fact: kind "lead", lifecycle "unknown" (we have not
 * confirmed open/closed), trust "Unverified". It carries no deadline and no
 * funding. `status` is "archived" so it sorts after active programs but is
 * grouped separately by `kind` in the home feed.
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
    deadlineVerified: false,
    fundingType: "unknown",
    fundingVerified: false,
    fundingScore: 0,
    status: "archived",
    firstSeen: lead.firstSeenAt,
    likelyEligibleFor: [],
    lastChecked: lead.lastChecked,
    sourceCount: 1,
    trust: lead.trust,
    kind: "lead",
    lifecycle: "unknown",
    trustLabel: "Unverified",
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
    if (filters.eligibleOnly && filters.currentLevel !== "none") {
      if (entry.status !== "active") continue
      if (!entry.likelyEligibleFor.includes(filters.currentLevel)) continue
    }
    if (filters.funding !== "all" && entry.fundingType !== FUNDING_FILTER[filters.funding]) continue
    if (filters.trust && filters.trust !== "all") {
      if (entry.trustLabel.toLowerCase() !== filters.trust) continue
    }
    if (filters.deadlineWindow !== "all") {
      const n = Number(filters.deadlineWindow)
      if (!(entry.deadlineVerified && entry.nextDeadline !== null)) continue
      const deadline = entry.nextDeadline
      if (deadline < today) continue
      const end = addDays(today, n)
      if (deadline > end) continue
    }
    result.push(entry)
  }

  return result
}

export function sortIndex(
  entries: ProgramIndexEntry[],
  sort: "newest" | "best-funded" | "deadline",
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
 * Sort within the fixed group order (active → unverified → closed). The chosen
 * sort applies inside each group, so a client re-sort never mixes the groups.
 */
export function sortGrouped(
  entries: ProgramIndexEntry[],
  sort: "newest" | "best-funded" | "deadline",
): ProgramIndexEntry[] {
  const groups: ProgramIndexEntry[][] = [[], [], []]
  for (const entry of entries) groups[groupRank(entry)]!.push(entry)
  return groups.flatMap((group) => sortIndex(group, sort))
}
