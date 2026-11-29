// Search orchestration: budget checks, key rotation, cooldowns, caching, and
// provider fallback. The discovery layer asks for results; this module decides
// who pays for them and how often.

import {
  ProviderAuthError,
  ProviderQuotaError,
  ProviderRequestError,
  type FetchLike,
} from "../http"
import {
  getCachedSearch,
  recordSearchCall,
  searchCallsThisMonth,
  searchKeyReady,
  searchMonth,
  setCachedSearch,
  setSearchKeyCooldown,
  type StateStore,
} from "../state"
import type {
  PipelineConfig,
  ProviderKeyConfig,
  SearchProviderId,
  SearchResult,
} from "../types"
import { SEARCH_CALLS } from "./providers"

export const SEARCH_CACHE_TTL_MS = 24 * 60 * 60_000

const PROVIDER_ORDER: SearchProviderId[] = ["brave", "exa", "tavily"]
const DEFAULT_COOLDOWN_MS = 60 * 60_000
const AUTH_COOLDOWN_MS = 24 * 60 * 60_000
const BRAVE_MIN_INTERVAL_MS = 1_100

export interface SearchHit {
  query: string
  result: SearchResult
}

export interface SearchRun {
  hits: SearchHit[]
  errors: string[]
  calls: number
  providers: SearchProviderId[]
  skipped: string[]
}

export interface SearchClient {
  /** Providers with a key configured. */
  configured(): SearchProviderId[]
  /** Providers that still have monthly budget and a ready key. */
  usable(): SearchProviderId[]
  searchAll(queries: string[]): Promise<SearchRun>
}

export interface SearchClientOptions {
  config: PipelineConfig
  store: StateStore
  now: Date
  fetchImpl?: FetchLike
  sleep?: (ms: number) => Promise<void>
  timeoutMs?: number
}

export function createSearchClient(options: SearchClientOptions): SearchClient {
  const { config, store, now } = options
  const fetchImpl = options.fetchImpl ?? fetch
  const sleep =
    options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)))
  const timeoutMs = options.timeoutMs ?? 20_000
  const month = searchMonth(now)
  const rotation: Partial<Record<SearchProviderId, number>> = {}
  let lastBraveAt = 0

  function settingsFor(id: SearchProviderId) {
    const settings = config.search.providers[id]
    if (!settings || settings.keys.length === 0) return null
    return settings
  }

  function budgetLeft(id: SearchProviderId): number {
    const cap = config.search.budgets.monthlyCalls[id]
    return cap - searchCallsThisMonth(store.get(), id, month)
  }

  function configured(): SearchProviderId[] {
    return PROVIDER_ORDER.filter((id) => settingsFor(id) !== null)
  }

  function usable(): SearchProviderId[] {
    return configured().filter((id) => budgetLeft(id) > 0)
  }

  function pickKey(id: SearchProviderId): ProviderKeyConfig | null {
    const settings = settingsFor(id)
    if (!settings) return null
    const state = store.get()
    const ready = settings.keys.filter((key) => searchKeyReady(state, id, key.label, now))
    if (ready.length === 0) return null
    const index = rotation[id] ?? 0
    const key = ready[index % ready.length]!
    rotation[id] = (index + 1) % ready.length
    return key
  }

  function coolDown(
    id: SearchProviderId,
    key: ProviderKeyConfig,
    untilMs: number,
    message: string,
  ): void {
    const until = new Date(now.getTime() + untilMs).toISOString()
    store.set(setSearchKeyCooldown(store.get(), id, key.label, until, message))
  }

  async function callProvider(
    id: SearchProviderId,
    key: ProviderKeyConfig,
    query: string,
  ): Promise<SearchResult[]> {
    if (id === "brave") {
      const wait = BRAVE_MIN_INTERVAL_MS - (now.getTime() - lastBraveAt)
      if (lastBraveAt > 0 && wait > 0) await sleep(wait)
      lastBraveAt = now.getTime()
    }

    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    try {
      return await SEARCH_CALLS[id]({
        query,
        limit: config.search.budgets.resultsPerQuery,
        apiKey: key.apiKey,
        signal: controller.signal,
        fetchImpl,
      })
    } finally {
      clearTimeout(timer)
    }
  }

  async function searchAll(queries: string[]): Promise<SearchRun> {
    const run: SearchRun = {
      hits: [],
      errors: [],
      calls: 0,
      providers: configured(),
      skipped: [],
    }

    if (run.providers.length === 0) {
      run.skipped.push("no search provider is configured")
      return run
    }

    const seen = new Set<string>()
    let queryIndex = 0
    let budgetWarningAdded = false

    for (const rawQuery of queries) {
      const query = rawQuery.replace(/\s+/g, " ").trim()
      if (!query) continue

      const available = usable()
      if (available.length === 0) {
        if (!budgetWarningAdded) {
          run.skipped.push("every search provider is out of monthly budget or cooling down")
          budgetWarningAdded = true
        }
        break
      }

      const start = queryIndex % available.length
      queryIndex += 1
      let produced = false

      for (let offset = 0; offset < available.length; offset += 1) {
        const id = available[(start + offset) % available.length]!
        const key = pickKey(id)
        if (!key) continue

        const cached = getCachedSearch(store.get(), id, query, now, SEARCH_CACHE_TTL_MS)
        if (cached !== null) {
          produced = addHits(run, seen, query, cached)
          if (produced) break
          continue
        }

        if (budgetLeft(id) <= 0) continue

        try {
          const results = await callProvider(id, key, query)
          run.calls += 1

          let state = recordSearchCall(store.get(), id, key.label, month)
          state = setCachedSearch(state, id, query, results, now)
          store.set(state)

          produced = addHits(run, seen, query, results)
          if (produced) break
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err)
          run.errors.push(`${id}: ${message}`)

          if (err instanceof ProviderQuotaError) {
            coolDown(id, key, err.retryAfterMs ?? DEFAULT_COOLDOWN_MS, message)
          } else if (err instanceof ProviderAuthError) {
            coolDown(id, key, AUTH_COOLDOWN_MS, message)
          } else if (err instanceof ProviderRequestError && err.status === 402) {
            coolDown(id, key, AUTH_COOLDOWN_MS, message)
          }
        }
      }
    }

    return run
  }

  return { configured, usable, searchAll }
}

function addHits(
  run: SearchRun,
  seen: Set<string>,
  query: string,
  results: SearchResult[],
): boolean {
  let added = false
  for (const result of results) {
    if (seen.has(result.url)) continue
    seen.add(result.url)
    run.hits.push({ query, result })
    added = true
  }
  return added
}
