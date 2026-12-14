// Discovery stage: search for official scholarships the registry does not list.
//
// Nightly runs used to skip this surface entirely, so the site only ever
// refreshed programs it already knew. This stage runs both discovery surfaces
// before the research queue:
//   - the registry surfaces (provider index pages, sitemaps, feeds), and
//   - the search API surface (Brave/Exa/Tavily), filtered to official hosts.
// Everything it finds is a candidate in `pipeline/candidates.json`. Research,
// verification and the official-host gate still decide what publishes.
import { existsSync } from "node:fs"
import { loadProgramsFrom } from "../../src/lib/data"
import type { Program } from "../../src/lib/schema"
import {
  isAdministrativePage,
  loadCandidates,
  mergeCandidates,
  pruneCandidates,
  runDiscovery,
  saveCandidates,
  type DiscoveryResult,
} from "./discover"
import type { FetchLike } from "./http"
import { normalizeUrlKey } from "./provenance"
import { runSearchDiscovery, type SearchDiscoveryResult } from "./search/discover"
import { loadSourcesWithDiscovered } from "./sources"
import type { StateStore } from "./state"
import type { Candidate, DiscoveryRunReport, PipelineConfig, Router } from "./types"

export interface DiscoverStageOptions {
  config: PipelineConfig
  router: Router
  store: StateStore
  now: Date
  fetchImpl?: FetchLike
  sleep?: (ms: number) => Promise<void>
  random?: () => number
  /** Manual runs may bypass the 20-hour search guard. */
  forceSearch?: boolean
}

export interface DiscoverStageResult {
  surface: DiscoveryResult | null
  search: SearchDiscoveryResult | null
  /** Discovery failures are reported, never fatal. */
  errors: string[]
}

function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}

export async function discoverNewSources(
  options: DiscoverStageOptions,
): Promise<DiscoverStageResult> {
  const { config, router, store, now } = options
  const sources = loadSourcesWithDiscovered(config.registryPath, config.discoveredSourcesPath)
  const errors: string[] = []
  let surface: DiscoveryResult | null = null
  let search: SearchDiscoveryResult | null = null

  try {
    surface = await runDiscovery({
      config,
      router,
      store,
      sources,
      now,
      fetchImpl: options.fetchImpl,
      budgets: config.discovery,
      sleep: options.sleep,
      random: options.random,
    })
    errors.push(...surface.errors)
  } catch (err) {
    errors.push(`discovery failed: ${messageOf(err)}`)
  }

  try {
    search = await runSearchDiscovery({
      config,
      router,
      store,
      sources,
      now,
      fetchImpl: options.fetchImpl,
      sleep: options.sleep,
      random: options.random,
      force: options.forceSearch,
    })
    errors.push(...search.errors)
  } catch (err) {
    errors.push(`search discovery failed: ${messageOf(err)}`)
  }

  if (search !== null && search.candidates.length > 0) {
    const existing = loadCandidates(config.candidatesPath)
    const merged = mergeCandidates(existing, search.candidates, 200)
    saveCandidates(config.candidatesPath, pruneCandidates(merged, now))
  }

  // A discovery run can queue a page the site already lists, or a provider
  // notice rather than a scholarship. Settle those before the research queue
  // spends a session on them.
  rejectUnusableCandidates(config, now)

  return { surface, search, errors }
}

/** The discovery fields of the run report; null when discovery did not run. */
export function discoveryReportOf(result: DiscoverStageResult): DiscoveryRunReport | null {
  const { surface, search } = result
  if (surface === null && search === null && result.errors.length === 0) return null

  return {
    rounds: surface?.rounds ?? [],
    fetched: surface?.fetched ?? 0,
    accepted: surface?.accepted.length ?? 0,
    queries: surface?.queries ?? [],
    stopReason: surface?.stopReason ?? "none",
    errors: result.errors,
    ...(search
      ? {
          search: {
            queries: search.queries,
            calls: search.calls,
            fetched: search.fetched,
            candidates: search.candidates.length,
            stopReason: search.stopReason,
            skipped: search.skipped,
            errors: search.errors,
          },
        }
      : {}),
  }
}

/**
 * A candidate that was published in this run stops being pending. The match is
 * by official URL, which is the URL the research seed was built from.
 */
export function markPublishedCandidates(config: PipelineConfig, now: Date): number {
  const candidates = loadCandidates(config.candidatesPath)
  if (!candidates.some((item) => item.status === "pending-review")) return 0

  const programs = loadProgramsFrom(config.dataDir)
  const byUrl = new Map(programs.map((program) => [normalizeUrlKey(program.officialUrl), program.programId]))

  let changed = 0
  for (const candidate of candidates) {
    if (candidate.status !== "pending-review") continue
    const programId = byUrl.get(normalizeUrlKey(candidate.officialUrl))
    if (programId === undefined) continue
    candidate.status = "published"
    candidate.programId = programId
    changed += 1
  }

  if (changed > 0) saveCandidates(config.candidatesPath, pruneCandidates(candidates, now))
  return changed
}

// Words that carry no identity. "The Rhodes Scholarship" and "The Rhodes
// Scholarship for Pakistan" describe one award, so only the words that differ
// should decide whether a candidate is a second listing of a known program.
const TITLE_STOPWORDS = new Set([
  "the", "a", "an", "of", "for", "and", "in", "at", "to", "on", "by", "with",
  "scholarship", "scholarships", "scheme", "programme", "program", "entry",
  "now", "closed", "open", "application", "applications",
])
const PROVIDER_STOPWORDS = new Set([
  "the", "of", "for", "and", "in", "at", "to", "on", "a", "an", "uk", "us", "usa", "inc", "ltd",
])

function tokensOf(text: string, stopwords: Set<string>): Set<string> {
  const words = text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .split(" ")
    .filter((word) => word.length > 1 && !stopwords.has(word) && !/^\d+$/.test(word))
  return new Set(words)
}

function isSubset(part: Set<string>, whole: Set<string>): boolean {
  return part.size > 0 && [...part].every((word) => whole.has(word))
}

/**
 * Find an already-published program that describes the same award. Discovery
 * can reach a second page for a scholarship the site lists (a provider's news
 * post, a university's award page); such a candidate must never publish as a
 * duplicate program.
 */
export function findPublishedDuplicate(
  candidate: Pick<Candidate, "title" | "provider">,
  programs: Program[],
): Program | null {
  const title = tokensOf(candidate.title, TITLE_STOPWORDS)
  if (title.size === 0) return null
  const provider = tokensOf(candidate.provider, PROVIDER_STOPWORDS)

  for (const program of programs) {
    const otherTitle = tokensOf(program.title, TITLE_STOPWORDS)
    if (!isSubset(title, otherTitle) && !isSubset(otherTitle, title)) continue
    const otherProvider = tokensOf(program.provider, PROVIDER_STOPWORDS)
    if (![...provider].some((word) => otherProvider.has(word))) continue
    return program
  }
  return null
}

/** Settle queued candidates that can never become a new program. */
export function rejectUnusableCandidates(config: PipelineConfig, now: Date): number {
  const candidates = loadCandidates(config.candidatesPath)
  if (!candidates.some((item) => item.status === "pending-review")) return 0
  const programs = existsSync(config.dataDir) ? loadProgramsFrom(config.dataDir) : []

  let changed = 0
  for (const candidate of candidates) {
    if (candidate.status !== "pending-review") continue
    if (isAdministrativePage(candidate.title, candidate.officialUrl)) {
      candidate.status = "rejected"
      candidate.routeReason = "administrative page"
      changed += 1
      continue
    }
    const duplicate = findPublishedDuplicate(candidate, programs)
    if (duplicate !== null) {
      candidate.status = "rejected"
      candidate.routeReason = `already published as ${duplicate.programId}`
      changed += 1
    }
  }

  if (changed > 0) saveCandidates(config.candidatesPath, pruneCandidates(candidates, now))
  return changed
}
