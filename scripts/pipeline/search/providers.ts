// Provider-specific search calls. Each returns the same normalized shape so
// the discovery layer never has to know which vendor produced a URL.

import { getJson, postJson, type FetchLike } from "../http"
import type { SearchProviderId, SearchResult } from "../types"

export interface SearchCallOptions {
  query: string
  limit: number
  apiKey: string
  signal: AbortSignal
  fetchImpl?: FetchLike
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : []
}

function asString(value: unknown): string {
  return typeof value === "string" ? value : ""
}

function normalizeResults(
  provider: SearchProviderId,
  raw: unknown[],
): SearchResult[] {
  const seen = new Set<string>()
  const results: SearchResult[] = []

  for (const item of raw) {
    const record = asRecord(item)
    if (!record) continue
    const url = asString(record.url).trim()
    if (!/^https?:\/\//i.test(url)) continue
    if (seen.has(url)) continue
    seen.add(url)
    results.push({
      url,
      title: asString(record.title).replace(/\s+/g, " ").trim(),
      snippet: asString(record.description ?? record.text ?? record.content)
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 500),
      provider,
    })
  }

  return results
}

export async function braveSearch(options: SearchCallOptions): Promise<SearchResult[]> {
  const url = new URL("https://api.search.brave.com/res/v1/web/search")
  url.searchParams.set("q", options.query)
  url.searchParams.set("count", String(Math.min(20, options.limit)))
  url.searchParams.set("search_lang", "en")
  url.searchParams.set("safesearch", "moderate")

  const raw = await getJson(url.toString(), {
    headers: { "x-subscription-token": options.apiKey },
    signal: options.signal,
    fetchImpl: options.fetchImpl,
  })

  const web = asRecord(asRecord(raw)?.web)
  return normalizeResults("brave", asArray(web?.results))
}

export async function exaSearch(options: SearchCallOptions): Promise<SearchResult[]> {
  const raw = await postJson(
    "https://api.exa.ai/search",
    {
      query: options.query,
      numResults: Math.min(20, options.limit),
      type: "auto",
    },
    {
      headers: { "x-api-key": options.apiKey },
      signal: options.signal,
      fetchImpl: options.fetchImpl,
    },
  )

  return normalizeResults("exa", asArray(asRecord(raw)?.results))
}

export async function tavilySearch(options: SearchCallOptions): Promise<SearchResult[]> {
  const raw = await postJson(
    "https://api.tavily.com/search",
    {
      query: options.query,
      max_results: Math.min(20, options.limit),
      search_depth: "basic",
      include_answer: false,
      include_raw_content: false,
    },
    {
      headers: { authorization: `Bearer ${options.apiKey}` },
      signal: options.signal,
      fetchImpl: options.fetchImpl,
    },
  )

  return normalizeResults("tavily", asArray(asRecord(raw)?.results))
}

export const SEARCH_CALLS: Record<
  SearchProviderId,
  (options: SearchCallOptions) => Promise<SearchResult[]>
> = {
  brave: braveSearch,
  exa: exaSearch,
  tavily: tavilySearch,
}
