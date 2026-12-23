// Shared types for the data pipeline. Browser code must never import this
// module; it is Node-only and describes the robot's contracts.

import type { DetailBlock } from "../../src/lib/schema"
import type { FailureClassification } from "./failure"

export type AiTask = 'extract' | 'extract-long' | 'extract-image' | 'verify' | 'discover'

export interface ModelLimits {
  rpm: number
  rpd: number
  tpm: number
  tpd: number
}

export interface LimitEntry {
  providerId: ProviderId
  model: string
  limits: ModelLimits
  scope: 'org' | 'project' | 'account' | 'key'
}

export interface LeaseRequest {
  task: AiTask
  providerId?: ProviderId
  estimatedInputTokens: number
  maxOutputTokens: number
  excludeKeys?: string[]
  excludeProviders?: ProviderId[]
}

export interface KeyLease {
  providerId: ProviderId
  label: string
  model: string
  group: string
  reserve(tokens: number): boolean
  reconcile(usage: TokenUsage): void
  release(result?: {
    failed?: boolean
    failure?: FailureClassification
    usage?: TokenUsage
  }): void
}

export type ProviderId = 'gemini' | 'groq' | 'cloudflare' | 'openrouter'

export type SearchProviderId = 'brave' | 'exa' | 'tavily'

export type RunStatus = 'running' | 'paused' | 'complete' | 'failed'

export type ItemState =
  | 'pending'
  | 'fetched'
  | 'extracted'
  | 'verified'
  | 'published'
  | 'failed'
  | 'dead'

/**
 * `extract` reads facts and publishes them. `monitor` only watches the page
 * hash and asks a human to review a change; use it for official pages that do
 * not publish a machine-readable cycle.
 */
export type SourceMode = 'extract' | 'monitor'

export interface SourceConfig {
  sourceId: string
  programId: string | null
  provider: string
  officialHosts: string[]
  pageUrls: string[]
  indexUrls: string[]
  discovery: boolean
  archived: boolean
  mode: SourceMode
}

export interface PageSnapshot {
  url: string
  finalUrl: string
  status: number
  contentType: string
  hash: string
  text: string
  /** `<title>`, then `<h1>`. Metadata for the source list, never a fact. */
  title?: string | null
  /** Raw HTML for discovery link extraction; absent for PDFs and plain text. */
  html?: string
  /**
   * Base64 image bytes, present only for raster images. The vision path reads
   * this; the text path ignores it. `mimeType` is the declared image type.
   */
  image?: { mimeType: string; data: string }
}

export interface EvidenceFact {
  field: string
  quote: string
  sourceUrl: string
}

export interface ExtractedCycle {
  /** Null when the page does not name the intake; the publisher derives a label. */
  label: string | null
  /** Explicit page state in words. Dates win when the page also gives them. */
  status: 'open' | 'upcoming' | 'closed' | null
  dates: {
    opens: string | null
    deadline: string | null
    resultsDate: string | null
    studyStart: string | null
  }
  apply: {
    url: string | null
    portalName: string | null
    fee: string | null
  }
  evidence: EvidenceFact[]
}

export interface Guide {
  steps: string[]
  documents: string[]
  tips: string[]
  timeline: string[]
}

export interface Extraction {
  pageKind: 'program' | 'index' | 'unknown'
  cycles: ExtractedCycle[]
  guide: Guide | null
  /** Optional flexible body blocks; source-gated at merge. */
  details?: DetailBlock[]
}

export interface AiRequest {
  task: AiTask
  system: string
  user: string
  temperature: number
  maxOutputTokens: number
  /**
   * An image to read, for the vision tasks. Base64-encoded bytes plus the MIME
   * type. Text-only providers ignore it; a vision request is only routed to a
   * provider that can accept it.
   */
  image?: { mimeType: string; data: string }
  /**
   * JSON Schema for the reply. Providers that support constrained decoding
   * send it; the reply still goes through the Zod schema before use.
   */
  responseSchema?: Record<string, unknown>
}

export interface TokenUsage {
  inputTokens: number
  outputTokens: number
}

export interface ProviderResult {
  text: string
  usage?: TokenUsage
  /** A recovered condition worth putting in the run report (schema fallback). */
  warning?: string
}

export interface AiResponse {
  text: string
  providerId: ProviderId
  model: string
  keyLabel?: string
  usage?: TokenUsage
  warning?: string
}

export interface Router {
  complete(request: AiRequest, options?: { exclude?: ProviderId[] }): Promise<AiResponse>
  available(task: AiTask, exclude?: ProviderId[]): ProviderId[]
}

export interface Provider {
  id: ProviderId
  model: string
  complete(request: AiRequest, signal: AbortSignal): Promise<ProviderResult>
}

export interface ProviderKeyConfig {
  label: string
  apiKey: string
}

export interface ProviderSettings {
  apiKey: string
  model: string
  accountId?: string
  keys?: ProviderKeyConfig[]
}

export interface SearchProviderSettings {
  apiKey: string
  keys: ProviderKeyConfig[]
}

export interface SearchBudgets {
  maxQueriesPerRun: number
  resultsPerQuery: number
  maxFetchesPerRun: number
  monthlyCalls: Record<SearchProviderId, number>
  /** Minimum gap between two successful search-discovery passes. */
  minIntervalMs: number
  /** Gap before retrying a pass that ended with errors. */
  retryBackoffMs: number
}

/**
 * Local safety caps for one discovery pass. These are not vendor quotas: the
 * workflow job still has a 45-minute wall clock.
 */
export interface DiscoveryBudgets {
  maxRounds: number
  maxQueriesPerRound: number
  maxQueriesPerRun: number
  urlsPerQuery: number
  maxFetchesPerRun: number
  maxFetchesPerRound: number
  pagesPerClassifyCall: number
  maxClassifyCalls: number
  maxGapCalls: number
  maxCandidatesPerRun: number
  maxPendingCandidates: number
  minTextLength: number
  fetchTimeoutMs: number
  fetchAttempts: number
  softDeadlineMs: number
  hardDeadlineMs: number
  maxIndexUrlsPerSource: number
  maxChildSitemaps: number
  maxSurfaceUrlsPerSource: number
}

export interface SearchResult {
  url: string
  title: string
  snippet: string
  provider: SearchProviderId
}

export interface SearchKeyUsage {
  callsByMonth: Record<string, number>
  cooldownUntil: string | null
  lastError: string | null
}

export interface SearchProviderUsage {
  callsByMonth: Record<string, number>
  keys: Record<string, SearchKeyUsage>
}

export interface SearchCacheEntry {
  at: string
  results: SearchResult[]
}

export interface SearchState {
  usage: Record<string, SearchProviderUsage>
  cache: Record<string, SearchCacheEntry>
}

export type PipelineEngine = "loop" | "single-pass"

export interface PipelineConfig {
  dataDir: string
  leadsDir: string
  statePath: string
  registryPath: string
  /** Machine-owned overlay of sources the robot discovered and promoted. */
  discoveredSourcesPath: string
  candidatesPath: string
  runStatusPath: string
  reportsDir: string
  promptsDir: string
  profile: PipelineProfile
  /** Research engine: the tool loop (default) or the single-pass prefetch. */
  engine: PipelineEngine
  /** Per-site scrapers run before any extraction model. PIPELINE_SCRAPERS=off disables. */
  scrapers: boolean
  /** Limits for the single-pass engine; unused by the loop. */
  singlePass: {
    maxCandidates: number
    maxFetches: number
    packChars: number
    pageChars: number
  }
  providers: Partial<Record<ProviderId, ProviderSettings>>
  search: {
    providers: Partial<Record<SearchProviderId, SearchProviderSettings>>
    budgets: SearchBudgets
  }
  discovery: DiscoveryBudgets
  routing: Record<AiTask, ProviderId[]>
  dailyCallLimit: number
  /** Per-provider limit overrides; defaults come from limits.ts. */
  limits?: Partial<Record<ProviderId, LimitEntry>>
  /** How long a session waits for key capacity before giving up. */
  leaseWaitMs: number
  /** Re-research a published scholarship after this many days (open/upcoming). */
  recheckDays: number
  /** The same window for a program whose cycles are all closed or archived. */
  recheckClosedDays: number
  /** Always re-research when the nearest deadline is within this many days. */
  recheckNearDays: number
  maxAttempts: number
  requestTimeoutMs: number
  userAgent: string
}

export type PipelineProfile = "steady" | "boost"

export interface ItemCheckpoint {
  state: ItemState
  attempts: number
  hash: string | null
  lastError: string | null
  updatedAt: string
}

export interface RunCheckpoint {
  runId: string
  startedAt: string
  status: RunStatus
  items: Record<string, ItemCheckpoint>
}

export interface PageHealth {
  hash: string
  textLength: number
  lastFetchedAt: string
  failures: number
}

export interface SourceHealth {
  lastFetchedAt: string | null
  failures: number
  retired: boolean
  nextEligibleAt: string | null
}

export type KeyFailureKind = 'quota' | 'auth-transient' | 'auth-permanent' | 'request' | 'network'

export interface KeyUsage {
  callsByDay: Record<string, number>
  tokensByDay?: Record<string, number>
  cooldownUntil: string | null
  lastError: string | null
  fingerprint?: string | null
  orgId?: string | null
  disabledAt?: string | null
  lastFailureKind?: KeyFailureKind | null
}

export interface ProviderUsage {
  callsByDay: Record<string, number>
  tokensByDay?: Record<string, number>
  cooldownUntil: string | null
  lastError: string | null
  keys?: Record<string, KeyUsage>
}

export type DiscoveredVia =
  | 'sitemap'
  | 'rss'
  | 'index'
  | 'wayback-cdx'
  | 'commoncrawl-cdx'
  | 'search'

export interface DiscoveryQuery {
  id: string
  text: string
  round: number
  origin: 'seed' | 'gap'
  createdAt: string
}

export interface DiscoverySeenUrl {
  firstSeenAt: string
  status: number | null
  contentHash?: string
}

export interface DiscoveryHostHealth {
  lastFetchedAt: string | null
  failures: number
  nextEligibleAt: string | null
}

export interface DiscoveryState {
  seenUrls: Record<string, DiscoverySeenUrl>
  queries: DiscoveryQuery[]
  hostHealth: Record<string, DiscoveryHostHealth>
  /** ISO timestamp of the last successful search-discovery pass. */
  lastSearchAt?: string | null
  /** ISO timestamp of the last attempt, successful or not. Drives failure backoff. */
  lastSearchAttemptAt?: string | null
}

/**
 * The durable record of one scholarship's research across runs. A `paused`
 * session keeps its notes, so the next run resumes instead of starting over.
 */
export interface SessionCheckpoint {
  seedId: string
  programId: string | null
  status: "pending" | "researching" | "verifying" | "published" | "failed" | "blocked" | "paused"
  verification: "passed" | "partial" | "failed" | null
  passedFields: string[]
  /** Research attempts across runs, not turns. */
  attempts: number
  notes: string | null
  sources: string[]
  /** Hash of every page the session read, keyed by URL. */
  sourceHashes: Record<string, string>
  lastResearchedAt: string | null
  turns: number
  fetches: number
  searches: number
  inputTokens: number
  outputTokens: number
  lastError: string | null
  updatedAt: string
}

export interface PipelineState {
  version: 1
  run: RunCheckpoint | null
  pages: Record<string, PageHealth>
  sources: Record<string, SourceHealth>
  providers: Record<string, ProviderUsage>
  discovery: DiscoveryState
  search?: SearchState
  /** Durable per-scholarship sessions, keyed by `programId` or `seedId`. */
  sessions: Record<string, SessionCheckpoint>
  lastSuccessfulRun: string | null
}

export interface Candidate {
  candidateId: string
  title: string
  provider: string
  country: string | null
  officialUrl: string
  sourceId: string
  discoveredAt: string
  status: 'pending-review' | 'published' | 'lead' | 'rejected'
  foundByQuery?: string | null
  discoveredVia?: DiscoveredVia
  /** Set when the URL came from a paid search provider. */
  searchProvider?: SearchProviderId
  firstSeenAt?: string
  discoveryScore?: number
  /** Why the router chose the destination. Kept as the audit trail. */
  routeReason?: string
  programId?: string | null
  leadId?: string | null
  /** Old queue files still carry these; the loader strips them. */
  deadline?: string | null
  applyUrl?: string | null
  evidence?: EvidenceFact[]
}

export interface DiscoveryRunReport {
  rounds: Array<{
    round: number
    queries: string[]
    fetched: number
    accepted: number
    gaps: string[]
    stopReason: string | null
  }>
  fetched: number
  accepted: number
  queries: string[]
  stopReason: string
  errors: string[]
  search?: {
    queries: string[]
    calls: number
    fetched: number
    candidates: number
    stopReason: string
    skipped: string[]
    errors: string[]
  }
  routed?: Array<{
    candidateId: string
    destination: "program" | "lead" | "reject" | "existing"
    reason: string
    programId?: string
    leadId?: string
  }>
  /** Lead ids that were published as programs in this pass. */
  promoted?: string[]
}

export interface RunReport {
  runId: string
  startedAt: string
  finishedAt: string
  status: RunStatus
  published: string[]
  unchanged: string[]
  skipped: string[]
  failed: { item: string; error: string }[]
  /** Sources whose page could not be read; retried next run, not a failure. */
  blocked: string[]
  paused: string[]
  unhealthy: string[]
  /** Monitor-only sources whose page changed; a human must review them. */
  review: { sourceId: string; url: string; reason: string }[]
  /** Conditions that did not fail the run but weakened its result. */
  warnings: string[]
  candidates: number
  /** Candidates routed to the unconfirmed shelf this run. */
  leads: number
  /** Leads that became programs this run. */
  promoted: number
  checked: number
  /** Known pages the queue did not reach because the run hit `maxItems`. */
  remaining: number
  /** One entry per research session, in start order. */
  sessions: Array<{
    seedId: string
    programId: string | null
    status: "published" | "unchanged" | "failed" | "blocked" | "paused" | "skipped"
    verification: "passed" | "partial" | "failed" | null
    turns: number
    /** Every provider request, including retries; `turns` is parsed replies. */
    calls: number
    /** Requests that did not produce a parsed reply (`calls - turns`). */
    retries: number
    fetches: number
    searches: number
    inputTokens: number
    outputTokens: number
    /** Finalize evidence pack shape; null when no finalize turn ran. */
    packChars: number | null
    packPages: number | null
    deadlineWindowFirst: boolean | null
    /** Support facts removed because their quote was not on the page. */
    quoteDrops: number
    /** Key labels that served this scholarship, research and verification. */
    keys: string[]
    /** The verification vendor, and whether it differs from research. */
    verificationProvider: string | null
    verificationIndependent: boolean | null
    verifier: {
      provider: string
      keyLabel: string | null
      warning: string | null
      /** False when verification used the same vendor as extraction. */
      independent: boolean
    } | null
    commit: { sha: string | null; error: string | null } | null
    error: string | null
  }>
  sources: Record<string, { fetched: number; published: number; failed: number }>
  providers: Record<
    string,
    {
      calls: number
      errors: number
      cooldowns: number
      keys?: Record<string, { calls: number; errors: number; cooling: boolean }>
    }
  >
  discovery: DiscoveryRunReport | null
}

export interface RunSummary {
  runId: string
  status: RunStatus
  published: string[]
  unchanged: string[]
  failed: string[]
  paused: string[]
  unhealthy: string[]
  review: string[]
  warnings: string[]
  candidates: number
  leads: number
  promoted: number
  checked: number
  skipped: string[]
  sessions: RunReport["sessions"]
}
