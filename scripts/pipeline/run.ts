// The daily orchestrator. It walks known official pages, skips unchanged
// content, verifies facts, merges them, and writes data atomically. Every item
// is isolated: one broken page never aborts the run. Provider exhaustion pauses
// the run and leaves the item pending so the next run resumes it.
import { existsSync } from "node:fs"
import { todayInPakistan } from "../../src/lib/cycle-status"
import { loadProgramsFrom } from "../../src/lib/data"
import type { Program } from "../../src/lib/schema"
import { extractScholarship, repairExtraction, validateExtraction } from "./extract"
import { extractImageScholarship } from "./extract-image"
import {
  clearRobotsCache,
  fetchText,
  FetchError,
  robotsAllows,
  type FetchLike,
} from "./fetch"
import { mergeExtraction, setRunStatusLive, writeProgramFile } from "./publish"
import { ProvidersExhaustedError } from "./router"
import {
  loadCandidates,
  mergeCandidates,
  pruneCandidates,
  runDiscovery,
  saveCandidates,
  type DiscoveryResult,
} from "./discover"
import { loadLeadsFrom } from "./leads"
import { routeCandidates, type RouteResult } from "./route"
import { runSearchDiscovery, type SearchDiscoveryResult } from "./search/discover"
import { loadSourcesWithDiscovered } from "./sources"
import {
  createFileStore,
  createMemoryStore,
  itemKey,
  pruneState,
  startOrResumeRun,
  updateItem,
  type StateStore,
} from "./state"
import type {
  DiscoveryRunReport,
  Extraction,
  PageSnapshot,
  PipelineConfig,
  ProviderId,
  RunReport,
  RunStatus,
  RunSummary,
  Router,
  SourceConfig,
  SourceHealth,
} from "./types"
import { verifyExtraction } from "./verify-extraction"
import { writeReport } from "./report"

export interface RunOptions {
  config: PipelineConfig
  router: Router
  /** Shared with the router so checkpoints and provider usage never clobber. */
  store?: StateStore
  fetchImpl?: FetchLike
  now: Date
  dryRun: boolean
  maxItems: number
  sourceId?: string
  allowLive: boolean
  /** Maintenance runs can skip the discovery loop and only check known pages. */
  discovery?: boolean
  /** Manual runs may bypass the 20-hour search guard. */
  forceSearch?: boolean
  /** Injected by tests so fetch retries do not spend real time. */
  sleep?: (ms: number) => Promise<void>
  random?: () => number
}

export interface RunResult {
  summary: RunSummary
  report: RunReport
}

const MIN_PAGE_LENGTH = 400
const SOURCE_RETIRE_AFTER = 5
const MAX_BACKOFF_MINUTES = 24 * 60
// 4xx responses that mean the page is permanently gone. A 403 is excluded (it
// may be a cloud-IP block that clears), as are 408/425/429 (retryable).
const PERMANENT_FETCH_STATUSES = new Set([404, 410, 451])

function defaultSourceHealth(): SourceHealth {
  return { lastFetchedAt: null, failures: 0, retired: false, nextEligibleAt: null }
}

function markItemFailed(
  state: ReturnType<StateStore["get"]>,
  key: string,
  message: string,
  at: string,
  maxAttempts: number,
  deadLetter = true,
): ReturnType<StateStore["get"]> {
  const previous = state.run?.items[key]
  const attempts = (previous?.attempts ?? 0) + 1
  return updateItem(state, key, {
    state: deadLetter && attempts >= maxAttempts ? "dead" : "failed",
    attempts,
    lastError: message,
    updatedAt: at,
  })
}

function recordSourceFailure(
  state: ReturnType<StateStore["get"]>,
  sourceId: string,
  at: string,
): ReturnType<StateStore["get"]> {
  const previous = state.sources[sourceId] ?? defaultSourceHealth()
  const failures = previous.failures + 1
  const retired = failures >= SOURCE_RETIRE_AFTER
  const backoffMinutes = Math.min(MAX_BACKOFF_MINUTES, 15 * 2 ** failures)
  const nextEligibleAt = retired
    ? null
    : new Date(Date.parse(at) + backoffMinutes * 60_000).toISOString()

  return {
    ...state,
    sources: {
      ...state.sources,
      [sourceId]: { lastFetchedAt: at, failures, retired, nextEligibleAt },
    },
  }
}

function resetSourceHealth(
  state: ReturnType<StateStore["get"]>,
  sourceId: string,
  at: string,
): ReturnType<StateStore["get"]> {
  return {
    ...state,
    sources: {
      ...state.sources,
      [sourceId]: { lastFetchedAt: at, failures: 0, retired: false, nextEligibleAt: null },
    },
  }
}

function updatePage(
  state: ReturnType<StateStore["get"]>,
  key: string,
  snapshot: PageSnapshot,
  at: string,
): ReturnType<StateStore["get"]> {
  return {
    ...state,
    pages: {
      ...state.pages,
      [key]: {
        hash: snapshot.hash,
        textLength: snapshot.text.length,
        lastFetchedAt: at,
        failures: 0,
      },
    },
  }
}

function sourceIsHealthy(source: SourceConfig, state: ReturnType<StateStore["get"]>, now: Date): boolean {
  const health = state.sources[source.sourceId] ?? defaultSourceHealth()
  if (health.retired) return false
  if (health.nextEligibleAt === null) return true
  return Date.parse(health.nextEligibleAt) <= now.getTime()
}

function providerStats(
  state: ReturnType<StateStore["get"]>,
  today: string,
  now: Date,
): RunReport["providers"] {
  const result: RunReport["providers"] = {}

  for (const [providerId, usage] of Object.entries(state.providers)) {
    let keyStats: Record<string, { calls: number; errors: number; cooling: boolean }> | undefined
    if (usage.keys && Object.keys(usage.keys).length > 0) {
      keyStats = {}
      for (const [label, k] of Object.entries(usage.keys)) {
        keyStats[label] = {
          calls: k.callsByDay[today] ?? 0,
          errors: k.lastError === null ? 0 : 1,
          cooling: k.cooldownUntil !== null && Date.parse(k.cooldownUntil) > now.getTime(),
        }
      }
    }

    result[providerId] = {
      calls: usage.callsByDay[today] ?? 0,
      errors: usage.lastError === null ? 0 : 1,
      cooldowns:
        usage.cooldownUntil !== null && Date.parse(usage.cooldownUntil) > now.getTime() ? 1 : 0,
      ...(keyStats ? { keys: keyStats } : {}),
    }
  }

  return result
}

/**
 * Run one pass over the registry. Returns both the short summary used by the
 * CLI and the full report written to `pipeline/runs/`.
 */
export async function runPipeline(options: RunOptions): Promise<RunResult> {
  const { config, router, now, dryRun, maxItems, sourceId, allowLive } = options
  const discoveryEnabled = options.discovery ?? true
  const fetchImpl = options.fetchImpl ?? fetch
  const startedAt = now.toISOString()
  const today = todayInPakistan(now)
  const runId = startedAt.replace(/[:.]/g, "-")

  const baseStore = options.store ?? createFileStore(config.statePath)
  // A dry run may share the caller's memory store with the router so the
  // report sees every call. A file store is always replaced: a dry run must
  // never write state to disk.
  const store = dryRun && baseStore.kind === "file" ? createMemoryStore(baseStore.get()) : baseStore

  clearRobotsCache()

  const sources = loadSourcesWithDiscovered(config.registryPath, config.discoveredSourcesPath)
  const activeSources = sources.filter(
    (source) =>
      !source.archived && (sourceId === undefined || source.sourceId === sourceId),
  )

  const programs = new Map<string, Program>()
  if (existsSync(config.dataDir)) {
    for (const program of loadProgramsFrom(config.dataDir)) {
      programs.set(program.programId, program)
    }
  }
  let state = startOrResumeRun(store.get(), runId, startedAt)
  store.set(state)
  const currentRunId = state.run!.runId

  const published: string[] = []
  const unchanged: string[] = []
  const paused: string[] = []
  const skipped: string[] = []
  const failed: { item: string; error: string }[] = []
  const unhealthy = new Set<string>()
  const review: RunReport["review"] = []
  const warnings: string[] = []
  const warningSet = new Set<string>()
  const sourceStats: RunReport["sources"] = {}
  let checked = 0
  let processed = 0
  let remaining = 0
  let status: RunStatus = "running"
  let discoveryResult: DiscoveryResult | null = null
  let searchResult: SearchDiscoveryResult | null = null
  let routingResult: RouteResult | null = null
  const discoveryErrors: string[] = []

  const commit = (next: ReturnType<StateStore["get"]>): void => {
    // The router records each key's calls and cooldowns directly in the store.
    // `next` was built from an older snapshot, so keep the fresh provider state
    // or a checkpoint would silently erase every AI call made since then.
    state = { ...next, providers: store.get().providers }
    store.set(state)
  }

  const addWarning = (message: string): void => {
    if (warningSet.has(message)) return
    warningSet.add(message)
    warnings.push(message)
  }

  const statFor = (id: string): RunReport["sources"][string] => {
    sourceStats[id] ??= { fetched: 0, published: 0, failed: 0 }
    return sourceStats[id]!
  }

  const queue: Array<{ source: SourceConfig; url: string }> = []
  for (const source of activeSources) {
    if (source.programId === null) continue

    for (const url of source.pageUrls) {
      const key = itemKey(source.sourceId, url)
      const item = state.run!.items[key]
      if (item?.state === "published" || item?.state === "dead") continue
      queue.push({ source, url })
    }
  }

  // Monitor sources need no AI provider. Check them first so a provider outage
  // still updates hashes and flags a review instead of skipping the free work.
  queue.sort(
    (a, b) =>
      Number(a.source.mode !== "monitor") - Number(b.source.mode !== "monitor"),
  )

  try {
    for (const { source, url } of queue) {
      if (processed >= maxItems) break

      const key = itemKey(source.sourceId, url)

      if (!sourceIsHealthy(source, state, now)) {
        unhealthy.add(source.sourceId)
        skipped.push(key)
        continue
      }

      processed += 1
      statFor(source.sourceId)

      try {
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
          const message = "robots.txt disallows this URL"
          const previous = state.run!.items[key]
          commit(
            updateItem(state, key, {
              state: "dead",
              attempts: (previous?.attempts ?? 0) + 1,
              lastError: message,
              updatedAt: startedAt,
            }),
          )
          failed.push({ item: key, error: message })
          statFor(source.sourceId).failed += 1
          continue
        }

        let snapshot: PageSnapshot
        try {
          snapshot = await fetchText(url, {
            fetchImpl,
            timeoutMs: config.requestTimeoutMs,
            maxAttempts: config.maxAttempts,
            userAgent: config.userAgent,
            sleep: options.sleep,
            random: options.random,
          })
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err)
          const status = err instanceof FetchError ? err.status : null
          if (status === 403) {
            addWarning(
              `${source.sourceId}: HTTP 403. The site may block cloud IPs; ` +
                "the source will retry after its cooldown.",
            )
          }
          // A page that is gone (404/410/451) will never succeed, so dead-letter
          // it after the normal attempt budget instead of retrying every run.
          const permanent =
            status !== null && PERMANENT_FETCH_STATUSES.has(status)
          commit(recordSourceFailure(state, source.sourceId, startedAt))
          commit(markItemFailed(state, key, message, startedAt, config.maxAttempts, permanent))
          failed.push({ item: key, error: message })
          statFor(source.sourceId).failed += 1
          continue
        }

        checked += 1
        statFor(source.sourceId).fetched += 1

        const previousPage = state.pages[key]

        if (previousPage !== undefined && previousPage.hash === snapshot.hash) {
          commit(
            updateItem(state, key, {
              state: "published",
              hash: snapshot.hash,
              lastError: null,
              updatedAt: startedAt,
            }),
          )
          commit(updatePage(state, key, snapshot, startedAt))
          commit(resetSourceHealth(state, source.sourceId, startedAt))
          unchanged.push(source.programId!)
          statFor(source.sourceId).published += 1
          continue
        }

        // Monitor-only sources have no machine-readable cycle. Store the hash
        // and ask a human to review a change; never extract or publish.
        if (source.mode === "monitor") {
          if (previousPage !== undefined && previousPage.hash !== snapshot.hash) {
            review.push({
              sourceId: source.sourceId,
              url,
              reason: "Official page changed; review the cycle and guide by hand",
            })
          } else {
            unchanged.push(source.programId!)
          }
          commit(
            updateItem(state, key, {
              state: "published",
              hash: snapshot.hash,
              lastError: null,
              updatedAt: startedAt,
            }),
          )
          commit(updatePage(state, key, snapshot, startedAt))
          commit(resetSourceHealth(state, source.sourceId, startedAt))
          continue
        }

        // An image (or a scanned PDF kept as image bytes) has no text to length-
        // check; it is validated by the vision path instead. Only text pages are
        // subject to the short/shrunk-page guard.
        const suspicious =
          snapshot.image === undefined &&
          (snapshot.text.length < MIN_PAGE_LENGTH ||
            (previousPage !== undefined &&
              previousPage.textLength > 0 &&
              snapshot.text.length < previousPage.textLength * 0.4))

        if (suspicious) {
          const message = `Suspicious page: ${snapshot.text.length} characters`
          commit(recordSourceFailure(state, source.sourceId, startedAt))
          commit(markItemFailed(state, key, message, startedAt, config.maxAttempts, false))
          failed.push({ item: key, error: message })
          statFor(source.sourceId).failed += 1
          continue
        }

        const program = programs.get(source.programId!)
        if (program === undefined) {
          const message = `No published program for ${source.programId}`
          commit(markItemFailed(state, key, message, startedAt, config.maxAttempts))
          failed.push({ item: key, error: message })
          statFor(source.sourceId).failed += 1
          continue
        }

        // Vision path: the page is an image or a scanned PDF with no text layer.
        // It runs its own extract + second-vision-model confirmation, so it does
        // not go through the text verifyExtraction below.
        if (snapshot.image) {
          const vision = await extractImageScholarship({
            source,
            snapshot,
            promptsDir: config.promptsDir,
            router,
            today,
          })
          for (const reason of vision.warnings) addWarning(`${source.programId}: ${reason}`)

          const merged = mergeExtraction(program, vision.extraction, source, {
            today,
            now,
            verifiedFields: vision.verifiedFields,
            guideVerified: false,
          })

          if (!dryRun) writeProgramFile(merged, config.dataDir)
          programs.set(merged.programId, merged)

          commit(
            updateItem(state, key, {
              state: "published",
              hash: snapshot.hash,
              lastError: null,
              updatedAt: startedAt,
            }),
          )
          commit(updatePage(state, key, snapshot, startedAt))
          commit(resetSourceHealth(state, source.sourceId, startedAt))
          published.push(merged.programId)
          statFor(source.sourceId).published += 1
          continue
        }

        let extraction: Extraction
        const textProviders = new Set<ProviderId>()

        try {
          const extracted = await extractScholarship({
            source,
            snapshot,
            promptsDir: config.promptsDir,
            router,
          })
          for (const providerId of extracted.providerIds) textProviders.add(providerId)
          extraction = extracted.extraction

          const errors = validateExtraction(extraction, snapshot, source)
          if (errors.length > 0) {
            const repaired = await repairExtraction({
              source,
              snapshot,
              promptsDir: config.promptsDir,
              router,
              previous: extraction,
              errors,
            })
            for (const providerId of repaired.providerIds) textProviders.add(providerId)
            extraction = repaired.extraction
          }
        } catch (err) {
          if (err instanceof ProvidersExhaustedError) throw err
          const message = err instanceof Error ? err.message : String(err)
          commit(markItemFailed(state, key, message, startedAt, config.maxAttempts))
          failed.push({ item: key, error: message })
          statFor(source.sourceId).failed += 1
          continue
        }

        const needsVerification = extraction.cycles.some(
          (cycle) => cycle.dates.deadline !== null || cycle.apply.url !== null,
        )
        if (
          needsVerification &&
          router.available("verify", [...textProviders]).length === 0
        ) {
          addWarning(
            `No independent verifier for ${source.programId}: ` +
              `the extraction used ${[...textProviders].join(", ")}. ` +
              "Deadlines and apply links stay provisional.",
          )
        }

        const verified = await verifyExtraction(
          router,
          source,
          snapshot,
          extraction,
          [...textProviders],
          config,
          today,
          fetchImpl,
        )

        for (const reason of verified.warnings) {
          // The pre-check above already covers a missing provider with a more
          // specific message. Everything else is a verifier failure worth
          // showing, for example an invalid key or a rejected quote.
          if (reason === "No second provider is available to verify this fact") continue
          addWarning(`${source.programId}: ${reason}`)
        }

        const merged = mergeExtraction(program, verified.extraction, source, {
          today,
          now,
          verifiedFields: verified.verifiedFields,
          guideVerified: verified.guideVerified,
        })

        if (!dryRun) writeProgramFile(merged, config.dataDir)
        programs.set(merged.programId, merged)

        commit(
          updateItem(state, key, {
            state: "published",
            hash: snapshot.hash,
            lastError: null,
            updatedAt: startedAt,
          }),
        )
        commit(updatePage(state, key, snapshot, startedAt))
        commit(resetSourceHealth(state, source.sourceId, startedAt))
        published.push(merged.programId)
        statFor(source.sourceId).published += 1
      } catch (err) {
        if (err instanceof ProvidersExhaustedError) {
          commit(
            updateItem(state, key, {
              state: "pending",
              lastError: err.message,
              updatedAt: startedAt,
            }),
          )
          paused.push(key)
          status = "paused"
          break
        }

        const message = err instanceof Error ? err.message : String(err)
        commit(markItemFailed(state, key, message, startedAt, config.maxAttempts))
        failed.push({ item: key, error: message })
        statFor(source.sourceId).failed += 1
      }
    }
  } finally {
    // Discovery is a review queue, never a publication. It runs after the
    // known-program queue, is skipped by dry runs, and its failures are
    // reported without failing the run.
    const discoveryAllowed =
      status !== "paused" && !dryRun && !(checked === 0 && failed.length > 0)

    if (discoveryAllowed && discoveryEnabled) {
      try {
        discoveryResult = await runDiscovery({
          config,
          router,
          store,
          sources: activeSources,
          now,
          fetchImpl,
          budgets: config.discovery,
          sleep: options.sleep,
          random: options.random,
        })
      } catch (err) {
        discoveryErrors.push(err instanceof Error ? err.message : String(err))
      }

      // A discovery monitor source pointed at a bare portal root with no index
      // page is usually a login/landing page: discovery can only see its
      // sitemap, not the public notice. Say so once so an operator can add the
      // notices URL. This never invents a URL; it only flags the blind spot.
      for (const source of activeSources) {
        if (source.mode !== "monitor" || !source.discovery || source.archived) continue
        const bareRoot = source.pageUrls.every((url) => {
          try {
            return new URL(url).pathname.replace(/\/$/, "") === ""
          } catch {
            return false
          }
        })
        if (bareRoot && source.indexUrls.length === 0) {
          addWarning(
            `${source.sourceId}: monitor source is a bare portal root with no index page; ` +
              "discovery can only read its sitemap. Add the public notices URL to indexUrls.",
          )
        }
      }

      // Search is a separate surface: it can find an official page that no
      // registry source links to. The frequency guard lives inside.
      try {
        searchResult = await runSearchDiscovery({
          config,
          router,
          store,
          sources: activeSources,
          now,
          fetchImpl,
          sleep: options.sleep,
          random: options.random,
          force: options.forceSearch,
        })
      } catch (err) {
        discoveryErrors.push(err instanceof Error ? err.message : String(err))
      }
      state = store.get()

      // The candidates file is an audit trail now, not a review gate. Append
      // the search candidates so the routing pass below sees them.
      let candidates = loadCandidates(config.candidatesPath)
      if (searchResult && searchResult.candidates.length > 0) {
        candidates = mergeCandidates(candidates, searchResult.candidates, 200)
        saveCandidates(config.candidatesPath, candidates)
      }
    }

    // Routing is deliberately independent of discovery: a maintenance run with
    // `--no-discovery` must still drain the pending queue, otherwise an item
    // discovered yesterday can sit unrouted forever.
    if (discoveryAllowed) {
      const candidates = loadCandidates(config.candidatesPath)
      if (candidates.some((item) => item.status === "pending-review")) {
        const priorCycles = new Map<string, number>()
        for (const program of programs.values()) {
          try {
            const host = new URL(program.officialUrl)
              .hostname.toLowerCase()
              .replace(/^www\d*\./, "")
            priorCycles.set(host, (priorCycles.get(host) ?? 0) + 1)
          } catch {
            // A malformed official URL is already a data error; skip the hint.
          }
        }

        try {
          routingResult = await routeCandidates({
            config,
            router,
            now,
            today,
            fetchImpl,
            programs,
            leads: loadLeadsFrom(config.leadsDir),
            candidates,
            pages: new Map([
              ...(discoveryResult?.pages ?? []),
              ...(searchResult?.pages ?? []),
            ]),
            registrySources: activeSources,
            priorCycles,
            dryRun,
          })
          saveCandidates(
            config.candidatesPath,
            pruneCandidates(routingResult.candidates, now),
          )
          for (const program of routingResult.programs) {
            programs.set(program.programId, program)
            if (!published.includes(program.programId)) published.push(program.programId)
          }
        } catch (err) {
          discoveryErrors.push(err instanceof Error ? err.message : String(err))
        }
      }
      state = store.get()
    }

    if (status !== "paused") {
      status = checked === 0 && failed.length > 0 ? "failed" : "complete"
    }

    // Pages the cap left behind. Unhealthy-source skips are excluded: they are
    // not work waiting for the next segment.
    remaining = Math.max(0, queue.length - processed - skipped.length)

    state = pruneState(
      {
        ...state,
        run: state.run === null ? null : { ...state.run, status },
        lastSuccessfulRun:
          status === "complete" && failed.length === 0 ? startedAt : state.lastSuccessfulRun,
      },
      now,
    )
    store.set(state)

    if (
      allowLive &&
      !dryRun &&
      status === "complete" &&
      checked > 0 &&
      failed.length === 0 &&
      unhealthy.size === 0
    ) {
      setRunStatusLive(config.runStatusPath, now)
    }
  }

  const searchQuiet =
    searchResult === null ||
    (searchResult.calls === 0 &&
      searchResult.fetched === 0 &&
      searchResult.candidates.length === 0 &&
      searchResult.errors.length === 0 &&
      searchResult.stopReason === "done")
  const routingQuiet =
    routingResult === null ||
    (routingResult.routed.length === 0 && routingResult.errors.length === 0)
  const discoveryQuiet =
    (discoveryResult === null ||
      (discoveryResult.stopReason === "none" &&
        discoveryResult.fetched === 0 &&
        discoveryResult.accepted.length === 0 &&
        discoveryResult.errors.length === 0)) &&
    searchQuiet &&
    routingQuiet
  const discoveryReport: DiscoveryRunReport | null =
    discoveryQuiet && discoveryErrors.length === 0
      ? null
      : {
          rounds: discoveryResult?.rounds ?? [],
          fetched: discoveryResult?.fetched ?? 0,
          accepted: discoveryResult?.accepted.length ?? 0,
          queries: discoveryResult?.queries ?? [],
          stopReason: discoveryResult?.stopReason ?? "none",
          errors: [
            ...(discoveryResult?.errors ?? []),
            ...(routingResult?.errors ?? []),
            ...discoveryErrors,
          ],
          ...(searchResult
            ? {
                search: {
                  queries: searchResult.queries,
                  calls: searchResult.calls,
                  fetched: searchResult.fetched,
                  candidates: searchResult.candidates.length,
                  stopReason: searchResult.stopReason,
                  skipped: searchResult.skipped,
                  errors: searchResult.errors,
                },
              }
            : {}),
          ...(routingResult ? { routed: routingResult.routed } : {}),
          ...(routingResult && routingResult.promoted.length > 0
            ? { promoted: routingResult.promoted }
            : {}),
        }

  const report: RunReport = {
    runId: currentRunId,
    startedAt,
    finishedAt: new Date().toISOString(),
    status,
    published,
    unchanged,
    skipped,
    failed,
    paused,
    unhealthy: [...unhealthy],
    review,
    warnings,
    // Everything this run turned up, across both discovery surfaces.
    candidates:
      (discoveryResult?.accepted.length ?? 0) + (searchResult?.candidates.length ?? 0),
    leads:
      routingResult?.routed.filter((item) => item.destination === "lead").length ?? 0,
    promoted: routingResult?.promoted.length ?? 0,
    checked,
    remaining,
    sources: sourceStats,
    providers: providerStats(state, today, now),
    discovery: discoveryReport,
  }

  if (!dryRun) writeReport(config, report)

  return {
    summary: {
      runId: currentRunId,
      status,
      published,
      unchanged,
      failed: failed.map((item) => item.item),
      paused,
      unhealthy: [...unhealthy],
      review: review.map((item) => item.url),
      warnings,
      candidates:
        (discoveryResult?.accepted.length ?? 0) + (searchResult?.candidates.length ?? 0),
      leads:
        routingResult?.routed.filter((item) => item.destination === "lead").length ?? 0,
      promoted: routingResult?.promoted.length ?? 0,
      checked,
    },
    report,
  }
}
