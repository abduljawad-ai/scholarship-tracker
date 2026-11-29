// Search discovery: ask a search API for pages the registry does not know,
// keep only official hosts or reputable pointers, and turn them into
// candidates. Aggregators are followed to the official page; they are never a
// fact source. The frequency guard keeps a ten-segment workflow from spending
// a month of Brave credit in one day.
import { todayInPakistan } from "../../../src/lib/cycle-status"
import {
  buildDiscoverRequest,
  candidateFromPage,
  candidateIdFor,
  parseDiscoveryResponse,
} from "../discover"
import { FetchError, fetchText, robotsAllows, type FetchLike } from "../fetch"
import { extractLinks } from "../html"
import { type StateStore } from "../state"
import { normalizeUrl } from "../text"
import { classifyHost } from "../trust"
import type {
  Candidate,
  PageSnapshot,
  PipelineConfig,
  Router,
  SearchProviderId,
  SearchResult,
  SourceConfig,
} from "../types"
import { createSearchClient } from "./client"

export type SearchStopReason =
  | "disabled"
  | "frequency"
  | "retry-backoff"
  | "no-provider"
  | "no-queries"
  | "fetch-cap"
  | "done"

export interface SearchDiscoveryOptions {
  config: PipelineConfig
  router: Router
  store: StateStore
  sources: SourceConfig[]
  now: Date
  fetchImpl?: FetchLike
  sleep?: (ms: number) => Promise<void>
  random?: () => number
  /** Bypass the 20-hour guard (manual runs only). */
  force?: boolean
}

export interface SearchDiscoveryResult {
  candidates: Candidate[]
  pages: Map<string, PageSnapshot>
  queries: string[]
  skipped: string[]
  errors: string[]
  calls: number
  fetched: number
  stopReason: SearchStopReason
}

const BASE_QUERIES = [
  "scholarship for Pakistani students {year}",
  "Sindh scholarship {year}",
  "HEC scholarship {year}",
  "fully funded scholarship Pakistan {year}",
  "scholarship for Pakistani students undergraduate",
  "scholarship for Pakistani students master's",
  "scholarship for Pakistani students PhD",
]

function buildQueries(sources: SourceConfig[], today: string): string[] {
  const year = String(Number(today.slice(0, 4)) + 1)
  const providerQueries = sources
    .filter((source) => source.discovery && !source.archived)
    .slice(0, 6)
    .map((source) => `${source.provider} scholarship ${year}`)
  const base = BASE_QUERIES.map((query) => query.replace("{year}", year))
  return [...new Set([...providerQueries, ...base])]
}

function providerFromTitle(title: string, host: string): string {
  const parts = title.split(/\s+[|–—]\s+/).map((part) => part.trim())
  if (parts.length > 1) {
    const candidate = parts[parts.length - 1]!
    if (candidate.length >= 3 && candidate.length <= 80) return candidate
  }
  return host
}

async function fetchPage(
  url: string,
  config: PipelineConfig,
  fetchImpl: FetchLike,
): Promise<PageSnapshot | null> {
  let allowed = false
  try {
    allowed = await robotsAllows(url, {
      fetchImpl,
      userAgent: config.userAgent,
      timeoutMs: 15_000,
    })
  } catch {
    allowed = false
  }
  if (!allowed) return null

  try {
    return await fetchText(url, {
      fetchImpl,
      timeoutMs: config.requestTimeoutMs,
      maxAttempts: config.maxAttempts,
      userAgent: config.userAgent,
    })
  } catch (err) {
    if (err instanceof FetchError) return null
    throw err
  }
}

function directCandidate(
  result: SearchResult,
  now: Date,
  existing: Set<string>,
): Candidate | null {
  let host = ""
  try {
    host = new URL(result.url).hostname.toLowerCase().replace(/^www\d*\./, "")
  } catch {
    return null
  }

  const title = result.title.trim() || host
  if (!title) return null

  return {
    candidateId: candidateIdFor(title, null, now.toISOString(), existing),
    title,
    provider: providerFromTitle(title, host),
    country: null,
    officialUrl: result.url,
    deadline: null,
    applyUrl: null,
    evidence: [{ field: "title", quote: title, sourceUrl: result.url }],
    sourceId: "search",
    discoveredAt: now.toISOString(),
    status: "pending-review",
    discoveredVia: "search",
    searchProvider: result.provider,
    firstSeenAt: now.toISOString(),
    discoveryScore: 0,
  }
}

export async function runSearchDiscovery(
  options: SearchDiscoveryOptions,
): Promise<SearchDiscoveryResult> {
  const { config, router, store, sources, now } = options
  const fetchImpl = options.fetchImpl ?? fetch
  const today = todayInPakistan(now)
  const budgets = config.search.budgets
  const result: SearchDiscoveryResult = {
    candidates: [],
    pages: new Map(),
    queries: [],
    skipped: [],
    errors: [],
    calls: 0,
    fetched: 0,
    stopReason: "done",
  }

  const client = createSearchClient({
    config,
    store,
    now,
    fetchImpl,
    sleep: options.sleep,
    timeoutMs: 20_000,
  })

  if (client.configured().length === 0) {
    result.stopReason = "no-provider"
    result.skipped.push("no search provider is configured")
    return result
  }

  const discovery = store.get().discovery
  if (!options.force) {
    const lastSuccess = discovery.lastSearchAt ? Date.parse(discovery.lastSearchAt) : Number.NaN
    if (!Number.isNaN(lastSuccess) && now.getTime() - lastSuccess < budgets.minIntervalMs) {
      result.stopReason = "frequency"
      result.skipped.push("the last successful search pass was under 20 hours ago")
      return result
    }

    // A failed pass must not wait the full interval, and must not retry on
    // every workflow segment either: one bad provider should not silence
    // discovery for a day, and a broken one should not burn the month's
    // credit in a day.
    const lastAttempt = discovery.lastSearchAttemptAt
      ? Date.parse(discovery.lastSearchAttemptAt)
      : Number.NaN
    if (!Number.isNaN(lastAttempt) && now.getTime() - lastAttempt < budgets.retryBackoffMs) {
      result.stopReason = "retry-backoff"
      result.skipped.push("the last search attempt failed; retrying after a short backoff")
      return result
    }
  }

  const queries = buildQueries(sources, today).slice(0, budgets.maxQueriesPerRun)
  result.queries = queries
  if (queries.length === 0) {
    result.stopReason = "no-queries"
    return result
  }

  const searchRun = await client.searchAll(queries)
  result.calls = searchRun.calls
  result.errors.push(...searchRun.errors)
  result.skipped.push(...searchRun.skipped)

  const existing = new Set<string>()
  const accepted: Candidate[] = []
  const seenUrls = new Set<string>()
  const officialUrls: Array<{ url: string; provider: string; foundBy: SearchResult }> = []
  const registryHosts = sources.flatMap((source) => source.officialHosts)

  const addCandidate = (candidate: Candidate | null): void => {
    if (!candidate) return
    const key = normalizeUrl(candidate.officialUrl)
    if (seenUrls.has(key)) return
    seenUrls.add(key)
    existing.add(candidate.candidateId)
    accepted.push(candidate)
  }

  for (const hit of searchRun.hits) {
    const key = normalizeUrl(hit.result.url)
    if (seenUrls.has(key)) continue

    let host = ""
    try {
      host = new URL(hit.result.url).hostname.toLowerCase().replace(/^www\d*\./, "")
    } catch {
      continue
    }

    const authority = classifyHost(host, registryHosts)

    if (authority.official) {
      officialUrls.push({ url: hit.result.url, provider: hit.result.title, foundBy: hit.result })
      continue
    }

    if (authority.authority === "aggregator") {
      if (result.fetched >= budgets.maxFetchesPerRun) continue
      result.fetched += 1
      const page = await fetchPage(hit.result.url, config, fetchImpl)
      if (!page) continue
      const links = extractLinks(page.html ?? "", page.finalUrl)
      let added = 0
      for (const link of links) {
        let linkHost = ""
        try {
          linkHost = new URL(link).hostname.toLowerCase().replace(/^www\d*\./, "")
        } catch {
          continue
        }
        if (!classifyHost(linkHost, []).official) continue
        officialUrls.push({ url: link, provider: hit.result.title, foundBy: hit.result })
        added += 1
        if (added >= 5) break
      }
      continue
    }

    if (authority.authority === "recognised-body" || authority.authority === "publication") {
      addCandidate(directCandidate(hit.result, now, existing))
    }
  }

  // Official pages need one fetch and one classification batch.
  const officialPages: Array<{
    page: PageSnapshot
    meta: { source: SourceConfig; provider: string; foundBy: SearchResult }
  }> = []
  const uniqueOfficial = new Map<string, { url: string; provider: string; foundBy: SearchResult }>()
  for (const entry of officialUrls) {
    const key = normalizeUrl(entry.url)
    if (!uniqueOfficial.has(key)) uniqueOfficial.set(key, entry)
  }

  for (const entry of uniqueOfficial.values()) {
    if (result.fetched >= budgets.maxFetchesPerRun) {
      result.stopReason = "fetch-cap"
      break
    }
    result.fetched += 1
    const page = await fetchPage(entry.url, config, fetchImpl)
    if (!page) continue
    result.pages.set(normalizeUrl(entry.url), page)
    result.pages.set(normalizeUrl(page.finalUrl), page)
    if (page.text.length < 400) continue

    let host = ""
    try {
      host = new URL(page.finalUrl).hostname.toLowerCase().replace(/^www\d*\./, "")
    } catch {
      continue
    }

    officialPages.push({
      page,
      meta: {
        source: {
          sourceId: "search",
          programId: null,
          provider: entry.provider,
          officialHosts: [host],
          pageUrls: [page.finalUrl],
          indexUrls: [],
          discovery: true,
          archived: false,
          mode: "extract",
        },
        provider: entry.provider,
        foundBy: entry.foundBy,
      },
    })
  }

  if (officialPages.length > 0 && router.available("discover").length > 0) {
    for (let index = 0; index < officialPages.length; index += 5) {
      const batch = officialPages.slice(index, index + 5)
      try {
        const response = await router.complete(
          buildDiscoverRequest(batch.map((entry) => entry.page), config.promptsDir),
        )
        const drafts = parseDiscoveryResponse(response.text)
        const byUrl = new Map(
          batch.map((entry) => [normalizeUrl(entry.page.finalUrl), entry]),
        )

        for (const draft of drafts) {
          const entry = byUrl.get(normalizeUrl(draft.url))
          if (!entry) continue
          const candidate = candidateFromPage(
            draft,
            entry.page,
            {
              source: entry.meta.source,
              via: "search",
              foundByQuery: entry.meta.foundBy.title,
              score: 0,
              searchProvider: entry.meta.foundBy.provider as SearchProviderId,
            },
            accepted,
            today,
            now,
          )
          addCandidate(candidate)
        }
      } catch (err) {
        result.errors.push(
          `Search classification failed: ${err instanceof Error ? err.message : String(err)}`,
        )
      }
    }
  } else if (officialPages.length > 0) {
    result.errors.push("No provider is available to classify official search results")
  }

  result.candidates = accepted.slice(0, 30)

  // Only a clean pass earns the long interval. A pass that ended with errors
  // records the attempt alone, so the retry backoff applies and the next
  // segment can try again instead of waiting 20 hours.
  const healthy = result.errors.length === 0
  const state = store.get()
  store.set({
    ...state,
    discovery: {
      ...state.discovery,
      lastSearchAttemptAt: now.toISOString(),
      ...(healthy ? { lastSearchAt: now.toISOString() } : {}),
    },
  })

  return result
}
