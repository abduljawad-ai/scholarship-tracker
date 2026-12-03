// Prefetch for the single-pass engine. The candidate list is built and filtered
// to official hosts before any model sees it, so a routing mistake can only
// choose among pages the seed already trusts.
import { hostAllowed } from "./provenance"
import { normalizeUrl } from "./text"
import type { Observation, ResearchSeed } from "./agent/types"

export type FetchPage = (url: string, from: string, focus?: string) => Promise<Observation>

/**
 * Official candidates in trust order: the seed page first, then the registry's
 * page list, then its index pages, then any caller-supplied extras (search
 * hits). Duplicates and off-host URLs never enter.
 */
export function officialCandidates(
  seed: ResearchSeed,
  extras: string[] = [],
  limit = 8,
): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  const push = (url: string): void => {
    if (out.length >= limit) return
    if (!hostAllowed(url, seed.officialHosts)) return
    const key = normalizeUrl(url)
    if (key === "" || seen.has(key)) return
    seen.add(key)
    out.push(url)
  }

  push(seed.officialUrl)
  for (const url of seed.pageUrls ?? []) push(url)
  for (const url of seed.indexUrls ?? []) push(url)
  for (const url of extras) push(url)
  return out
}

export interface PrefetchResult {
  pages: Observation[]
  warnings: string[]
}

/**
 * Fetch candidates in order until `max` pages are read. A failed fetch is a
 * warning, not a failed seed: the next official candidate may still carry the
 * deadline.
 */
export async function fetchCandidates(
  urls: string[],
  fetchPage: FetchPage,
  from: string,
  max: number,
): Promise<PrefetchResult> {
  const pages: Observation[] = []
  const warnings: string[] = []
  const seenFinal = new Set<string>()

  for (const url of urls) {
    if (pages.length >= max) break
    try {
      const page = await fetchPage(url, from)
      const key = normalizeUrl(page.finalUrl)
      if (seenFinal.has(key)) continue
      seenFinal.add(key)
      pages.push(page)
    } catch (err) {
      warnings.push(`fetch ${url} failed: ${err instanceof Error ? err.message : String(err)}`)
    }
  }

  return { pages, warnings }
}
