// The agent's two tools: fetch a page (robots-checked, cached, truncated to
// an observation window) and search (filtered to the seed's official hosts).
import { htmlToText } from "../html"
import { todayInPakistan } from "../../../src/lib/cycle-status"
import { FetchError, fetchText, robotsAllows } from "../fetch"
import { extractImageText } from "../extract-image"
import type { FetchLike } from "../http"
import { classifyHost, hostAllowed, ProvenanceTracker } from "../provenance"
import { createSearchClient } from "../search/client"
import type { PipelineConfig, Router, SourceConfig } from "../types"
import type { StateStore } from "../state"
import type { Observation, ResearchSeed, SearchObservation, SourceNote } from "./types"

const OBSERVATION_LIMIT = 8_000

export interface AgentTools {
  fetch(url: string, from: string, focus?: string): Promise<Observation>
  search(query: string): Promise<SearchObservation[]>
  sources(): SourceNote[]
  /** Hashes of the pages fetched so far, keyed by the requested URL. */
  hashes(): Record<string, string>
  tracker: ProvenanceTracker
  /** Warnings from image reads; the session copies these into its result. */
  warnings: string[]
}

export interface AgentToolsOptions {
  config: PipelineConfig
  store: StateStore
  fetchImpl: FetchLike
  seed: ResearchSeed
  now: () => Date
  router?: Router
  /**
   * Characters of one page kept in an observation. The loop uses the default
   * window because the model reads pages turn by turn; the single-pass engine
   * keeps the whole page so the deadline pack can see its tail.
   */
  observationLimit?: number
}

/** The image extractor wants a SourceConfig; the agent only has a seed. */
function sourceFromSeed(seed: ResearchSeed): SourceConfig {
  return {
    sourceId: seed.sourceId ?? seed.seedId,
    programId: seed.programId,
    provider: seed.provider,
    officialHosts: seed.officialHosts,
    pageUrls: [seed.officialUrl],
    indexUrls: [],
    discovery: false,
    archived: false,
    mode: "extract",
  }
}

export function createAgentTools(options: AgentToolsOptions): AgentTools {
  const { config, store, fetchImpl, seed, now } = options
  const observationLimit = options.observationLimit ?? OBSERVATION_LIMIT
  const tracker = new ProvenanceTracker(seed.officialUrl, seed.officialHosts)
  const cache = new Map<string, Observation>()
  const pageHashes = new Map<string, string>()
  const warnings: string[] = []

  async function fetch(url: string, from: string, focus?: string): Promise<Observation> {
    const key = url
    const cached = cache.get(key)
    if (cached) return cached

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
    if (!allowed) {
      throw new Error(`robots.txt disallows ${url}`)
    }

    let snapshot
    try {
      snapshot = await fetchText(url, {
        fetchImpl,
        timeoutMs: config.requestTimeoutMs,
        maxAttempts: config.maxAttempts,
        userAgent: config.userAgent,
      })
    } catch (err) {
      if (err instanceof FetchError) throw new Error(`fetch failed: ${err.message}`)
      throw new Error(err instanceof Error ? err.message : String(err))
    }

    const provenance = tracker.record(url, from, snapshot)
    let text: string
    if (snapshot.image) {
      if (!options.router) {
        warnings.push(`Image page ${url} could not be read: no verifier router configured`)
        text = ""
      } else {
        const extracted = await extractImageText({
          source: sourceFromSeed(seed),
          snapshot,
          router: options.router,
          promptsDir: config.promptsDir,
          today: todayInPakistan(now()),
        })
        text = extracted.text
        warnings.push(...extracted.warnings)
      }
    } else {
      text = snapshot.text || htmlToText(snapshot.html ?? "")
    }
    let truncated = false
    if (focus) {
      const at = text.toLowerCase().indexOf(focus.toLowerCase())
      if (at >= 0) {
        const start = Math.max(0, at - 1_000)
        text = text.slice(start, start + observationLimit)
        truncated = start + observationLimit < snapshot.text.length
      }
    }
    if (!focus && text.length > observationLimit) {
      text = text.slice(0, observationLimit)
      truncated = true
    }

    const observation: Observation = {
      url,
      finalUrl: snapshot.finalUrl,
      status: snapshot.status,
      title: snapshot.title ?? null,
      text,
      truncated,
      hash: snapshot.hash,
    }
    cache.set(key, observation)
    pageHashes.set(url, snapshot.hash)
    void provenance
    return observation
  }

  async function search(query: string): Promise<SearchObservation[]> {
    const client = createSearchClient({ config, store, now: now(), fetchImpl })
    const run = await client.searchAll([query])
    const out: SearchObservation[] = []
    for (const hit of run.hits) {
      const allowed = hostAllowed(hit.result.url, seed.officialHosts)
      out.push({
        query: hit.query,
        url: hit.result.url,
        title: hit.result.title,
        snippet: hit.result.snippet,
        provider: hit.result.provider,
        allowed,
        fetchable: allowed && classifyHost(hit.result.url, seed.officialHosts) !== "aggregator",
      })
    }
    return out
  }

  function sources(): SourceNote[] {
    return tracker.sources().map((entry) => ({
      url: entry.url,
      title: entry.title,
      parentUrl: entry.parentUrl,
      class: entry.class,
    }))
  }

  return { fetch, search, sources, hashes: () => Object.fromEntries(pageHashes), tracker, warnings }
}