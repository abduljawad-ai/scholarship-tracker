import type { FailureClassification } from "../failure"
import type { HostClass } from "../provenance"
import type { FetchLike } from "../http"
import type { StateStore } from "../state"
import type { RateLimitScheduler } from "../scheduler"
import type { DetailBlock, Program } from "../../../src/lib/schema"
import type {
  AiRequest,
  AiResponse,
  KeyLease,
  PipelineConfig,
  ProviderId,
  Router,
  TokenUsage,
} from "../types"

export type { HostClass }

export interface ResearchSeed {
  seedId: string
  programId: string | null
  title: string
  provider: string
  country: string | null
  officialUrl: string
  officialHosts: string[]
  /** Every official page the registry names, most useful first. */
  pageUrls?: string[]
  /** Official index pages that list the scholarship's pages. */
  indexUrls?: string[]
  sourceId?: string
  /** "unverified" for a discovered source that is not an official host. */
  verification?: "verified" | "unverified"
  /** True when discovery found the page rather than the curated registry. */
  discovered?: boolean
}

export interface SourceNote {
  url: string
  title: string | null
  parentUrl: string | null
  class: HostClass
}

export interface SupportFact {
  field: string
  value: unknown
  sourceUrl: string
  quote: string
}

export interface ProgramDraft {
  title: string
  provider: string
  /** Null when the page does not say; the publisher keeps the stored value. */
  providerType: "gov" | "university" | "foundation" | "org" | null
  country: string
  fundedLevels: string[]
  applicantStages: string[]
  fields: string[]
  eligibility: {
    nationalities: string[]
    ageMax: number | null
    minDegree: string | null
    minMarks: string | null
    englishTest: string | null
    experienceYears: number | null
    other: string[]
  }
  funding: {
    type: "fully-funded" | "stipend" | "tuition" | "partial" | "unknown" | null
    /** Null when the page does not say; never guessed. */
    tuitionCovered: boolean | null
    monthlyStipend: number | null
    currency: string | null
    otherBenefits: string[]
  }
  guide: { steps: string[]; documents: string[]; tips: string[]; timeline: string[] }
  cycles: Array<{
    label: string | null
    status: "open" | "upcoming" | "closed" | null
    dates: { opens: string | null; deadline: string | null; resultsDate: string | null; studyStart: string | null }
    apply: { url: string | null; portalName: string | null; fee: string | null }
  }>
  details?: DetailBlock[]
  sources: Array<{ url: string; title: string | null; lastVerified: string }>
}

export interface Observation {
  url: string
  finalUrl: string
  status: number
  title: string | null
  text: string
  truncated: boolean
  /** Content hash of the page as fetched; absent for test-hook observations. */
  hash?: string
}

export interface SearchObservation {
  query: string
  url: string
  title: string
  snippet: string
  provider: string
  allowed: boolean
  fetchable: boolean
}

export type AgentAction =
  | { action: "fetch"; url: string; from?: string; focus?: string }
  | { action: "search"; query: string }
  | { action: "finish" }

export interface AgentTurnResponse {
  notes: string
  next: AgentAction
  draft?: ProgramDraft
  support?: SupportFact[]
}

export interface AgentBudget {
  turns: number
  fetches: number
  searches: number
  images: number
  inputTokens: number
  outputTokens: number
}

export interface ResearchCheckpoint {
  seedId: string
  notes: string
  turns: number
  fetches: number
  searches: number
  sources: SourceNote[]
  updatedAt: string
}

export interface ResearchResult {
  status: "finished" | "budget" | "blocked" | "failed"
  notes: string
  sources: SourceNote[]
  /** The pages this session read, for the verifier's excerpt window. */
  pages: Observation[]
  /** Hashes of the pages this session read, keyed by URL, for the re-check. */
  sourceHashes: Record<string, string>
  draft: ProgramDraft | null
  support: SupportFact[]
  /** Successful parsed replies, kept for the historical turn metric. */
  turns: number
  /** Every provider request, including rejected replies and transport retries. */
  calls: number
  fetches: number
  searches: number
  inputTokens: number
  outputTokens: number
  /** Shape of the finalize evidence pack; null when no finalize ran. */
  pack: { chars: number; pages: number; deadlineFirst: boolean } | null
  /** Support facts removed because their quote was not on the page. */
  quoteDrops: number
  warnings: string[]
  error: string | null
  /** The provider that served the last successful turn, for verifier routing. */
  provider: ProviderId | null
  /** The leased key label that served the last successful turn, for the report. */
  keyLabel: string | null
}

export interface ResearchSessionDeps {
  config: PipelineConfig
  store: StateStore
  scheduler: RateLimitScheduler
  fetchImpl: FetchLike
  seed: ResearchSeed
  existing: Program | null
  budget: AgentBudget
  checkpoint?: ResearchCheckpoint
  /** Shared with the agent tools so an image page can be read. */
  router?: Router
  /** Test hook: one model turn through the session's leased key. */
  complete?: (request: AiRequest, lease: KeyLease) => Promise<AiResponse>
  fetchPage?: (url: string, from: string, focus?: string) => Promise<Observation>
  search?: (query: string) => Promise<SearchObservation[]>
}

export type ResearchComplete = (
  request: AiRequest,
  lease: KeyLease,
) => Promise<AiResponse>

export type ResearchFailure = {
  failed?: boolean
  failure?: FailureClassification
  usage?: TokenUsage
}

export type ResearchProviderId = ProviderId