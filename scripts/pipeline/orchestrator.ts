// The parallel orchestrator. It builds a seed queue, runs one research
// session per scholarship under a per-program lock, verifies, publishes under
// a publish lock, and commits each result. A run-budget or capacity stop
// checkpoints the session and re-queues it once.
import { existsSync, mkdirSync, writeFileSync } from "node:fs"
import path from "node:path"
import { loadProgramsFrom } from "../../src/lib/data"
import { todayInPakistan } from "../../src/lib/cycle-status"
import type { Program } from "../../src/lib/schema"
import { runResearchSession } from "./agent/session"
import type {
  AgentBudget,
  Observation,
  ProgramDraft,
  ResearchResult,
  ResearchSeed,
  SessionCheckpoint,
  SourceNote,
} from "./agent/types"
import { createCommitQueue } from "./commit"
import { loadCandidates } from "./discover"
import type { FetchLike } from "./http"
import { publishDraft, writeProgramFile } from "./publish"
import { RateLimitScheduler } from "./scheduler"
import { loadSourcesWithDiscovered } from "./sources"
import { createFileStore, createMemoryStore, startOrResumeRun, type StateStore } from "./state"
import type {
  Candidate,
  PipelineConfig,
  ProviderId,
  Router,
  RunReport,
  RunStatus,
  RunSummary,
} from "./types"
import { applyVerifierFixes, verifyProgram } from "./verifier"

export type SeedScope = "known" | "backlog" | "all"

export interface OrchestratorOptions {
  config: PipelineConfig
  store?: StateStore
  router: Router
  scheduler: RateLimitScheduler
  fetchImpl?: FetchLike
  now: Date
  dryRun: boolean
  maxItems: number
  seedScope: SeedScope
  maxSeeds: number
  sourceId?: string
  allowLive: boolean
  discovery?: boolean
  forceSearch?: boolean
  commit: boolean
  push: boolean
  concurrency: number
  runBudgetMs: number
  /** Per-session agent budget; defaults to DEFAULT_BUDGET. */
  budget?: AgentBudget
  sleep?: (ms: number) => Promise<void>
  /** Test hooks. */
  complete?: Parameters<typeof runResearchSession>[0]["complete"]
  fetchPage?: (url: string, from: string, focus?: string) => Promise<Observation>
  search?: Parameters<typeof runResearchSession>[0]["search"]
  seeds?: ResearchSeed[]
}

export interface OrchestratorResult {
  summary: RunSummary
  report: RunReport
}

function normalizeUrlKey(url: string): string {
  try {
    const parsed = new URL(url)
    parsed.hash = ""
    return parsed.toString().replace(/\/$/, "")
  } catch {
    return url
  }
}

/** Build the research seed queue from the registry and published programs. */
export function buildSeeds(
  config: PipelineConfig,
  options: {
    scope: SeedScope
    max: number
    sourceId?: string
    discovery?: boolean
    /** Discovery candidates to append; defaults to the persisted queue. */
    candidates?: Candidate[]
  },
): ResearchSeed[] {
  const sources = loadSourcesWithDiscovered(config.registryPath, config.discoveredSourcesPath)
  const programs = existsSync(config.dataDir) ? loadProgramsFrom(config.dataDir) : []
  const byUrl = new Map(programs.map((program) => [normalizeUrlKey(program.officialUrl), program]))

  const seeds: ResearchSeed[] = []
  const seenUrls = new Set<string>()
  const seenPrograms = new Set<string>()

  const push = (seed: ResearchSeed): void => {
    const urlKey = normalizeUrlKey(seed.officialUrl)
    if (seenUrls.has(urlKey)) return
    if (seed.programId && seenPrograms.has(seed.programId)) return
    seenUrls.add(urlKey)
    if (seed.programId) seenPrograms.add(seed.programId)
    seeds.push(seed)
  }

  for (const source of sources) {
    if (source.archived) continue
    if (options.sourceId !== undefined && source.sourceId !== options.sourceId) continue
    const known = source.programId !== null
    if (options.scope === "known" && !known) continue
    if (options.scope === "backlog" && known) continue
    if (!known && source.mode !== "extract") continue

    const program = known ? byUrl.get(normalizeUrlKey(source.pageUrls[0] ?? "")) ?? null : null
    push({
      seedId: source.sourceId,
      programId: source.programId,
      title: program?.title ?? source.provider,
      provider: source.provider,
      country: program?.country ?? null,
      officialUrl: source.pageUrls[0] ?? source.indexUrls[0] ?? "",
      officialHosts: source.officialHosts,
      sourceId: source.sourceId,
    })
  }

  // Published programs with no registry source still need a refresh.
  if (options.scope !== "backlog") {
    const registryUrls = new Set(sources.flatMap((source) => source.pageUrls.map(normalizeUrlKey)))
    for (const program of programs) {
      if (registryUrls.has(normalizeUrlKey(program.officialUrl))) continue
      push({
        seedId: `program:${program.programId}`,
        programId: program.programId,
        title: program.title,
        provider: program.provider,
        country: program.country,
        officialUrl: program.officialUrl,
        officialHosts: [new URL(program.officialUrl).hostname.replace(/^www\./, "")],
      })
    }
  }

  // Discovery finds official pages the registry does not list. It only adds
  // pointers here: the research session still has to read and verify the page.
  if (options.discovery) {
    const candidates = options.candidates ?? loadCandidates(config.candidatesPath)
    for (const candidate of candidates) {
      if (candidate.status !== "pending-review") continue
      push({
        seedId: `candidate:${candidate.candidateId}`,
        programId: null,
        title: candidate.title,
        provider: candidate.provider,
        country: candidate.country,
        officialUrl: candidate.officialUrl,
        officialHosts: [hostOf(candidate.officialUrl)],
        sourceId: candidate.sourceId,
      })
    }
  }

  return seeds.slice(0, options.max)
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "")
  } catch {
    return url
  }
}

/** Match a seed to an existing program by URL, then title/provider/country. */
export function matchProgram(
  seed: ResearchSeed,
  programs: Map<string, Program>,
): Program | null {
  if (seed.programId) {
    const direct = programs.get(seed.programId)
    if (direct) return direct
  }
  const urlKey = normalizeUrlKey(seed.officialUrl)
  for (const program of programs.values()) {
    if (normalizeUrlKey(program.officialUrl) === urlKey) return program
  }
  const title = seed.title.trim().toLowerCase()
  for (const program of programs.values()) {
    if (program.title.trim().toLowerCase() !== title) continue
    if (program.provider.toLowerCase() !== seed.provider.toLowerCase()) continue
    if (seed.country && program.country.toLowerCase() !== seed.country.toLowerCase()) continue
    return program
  }
  return null
}

const DEFAULT_BUDGET: AgentBudget = {
  turns: 12,
  fetches: 6,
  searches: 3,
  images: 0,
  inputTokens: 200_000,
  outputTokens: 40_000,
}

/** The audit trail lives beside the registry, never inside `src/data`. */
function researchPathFor(config: PipelineConfig, programId: string): string {
  return path.join(path.dirname(config.registryPath), "research", `${programId}.json`)
}

function writeResearchFile(
  config: PipelineConfig,
  programId: string,
  record: unknown,
): string {
  const file = researchPathFor(config, programId)
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, `${JSON.stringify(record, null, 2)}\n`, "utf8")
  return path.relative(process.cwd(), file)
}

interface SessionOutcome {
  seed: ResearchSeed
  status: "published" | "unchanged" | "failed" | "paused" | "skipped"
  result: ResearchResult | null
  error: string | null
}

export async function runPipeline(options: OrchestratorOptions): Promise<OrchestratorResult> {
  const { config, router, scheduler, now, dryRun } = options
  const fetchImpl = options.fetchImpl ?? fetch
  const startedAt = now.toISOString()
  const today = todayInPakistan(now)
  const runId = startedAt.replace(/[:.]/g, "-")

  const baseStore = options.store ?? createFileStore(config.statePath)
  const store =
    dryRun && baseStore.kind === "file" ? createMemoryStore(baseStore.get()) : baseStore

  let state = startOrResumeRun(store.get(), runId, startedAt)
  store.set(state)

  const programs = new Map<string, Program>()
  if (existsSync(config.dataDir)) {
    for (const program of loadProgramsFrom(config.dataDir)) programs.set(program.programId, program)
  }

  // Callers may pass seeds directly (tests, a re-queue); otherwise build them.
  const seeds = options.seeds ?? buildSeeds(config, {
    scope: options.seedScope,
    max: options.maxSeeds,
    sourceId: options.sourceId,
    discovery: options.discovery,
  })

  const commitQueue = createCommitQueue({
    cwd: process.cwd(),
    branch: "main",
    push: options.push,
    dryRun: dryRun || !options.commit,
    sleep: options.sleep,
  })

  const outcomes: SessionOutcome[] = []
  const publishedIds: string[] = []
  const queue = [...seeds]
  const deadline = Date.now() + options.runBudgetMs
  const locks = new Set<string>()
  let cursor = 0

  async function runSeed(seed: ResearchSeed): Promise<SessionOutcome> {
    const existing = matchProgram(seed, programs)
    let checkpoint: SessionCheckpoint | undefined
    let attempt = 0
    let outcome: SessionOutcome = { seed, status: "failed", result: null, error: "unknown" }
    const spent = { turns: 0, fetches: 0, searches: 0, inputTokens: 0, outputTokens: 0 }
    // Pages this session read, so its verifier can check facts against the text.
    const excerpts: Observation[] = []

    while (attempt < 2) {
      attempt += 1
      let result: ResearchResult
      const fetchPage = options.fetchPage
        ? async (url: string, from: string, focus?: string): Promise<Observation> => {
            const observation = await options.fetchPage!(url, from, focus)
            excerpts.push(observation)
            return observation
          }
        : undefined
      try {
        result = await runResearchSession({
          config,
          store,
          scheduler,
          fetchImpl,
          seed,
          existing,
          router,
          budget: attempt === 1 ? (options.budget ?? DEFAULT_BUDGET) : { ...(options.budget ?? DEFAULT_BUDGET), turns: 1 },
          checkpoint,
          complete: options.complete,
          fetchPage,
          search: options.search,
        })
      } catch (err) {
        outcome = {
          seed,
          status: "failed",
          result: null,
          error: err instanceof Error ? err.message : String(err),
        }
        break
      }

      if (result.status === "budget") {
        checkpoint = {
          seedId: seed.seedId,
          notes: result.notes,
          turns: result.turns,
          fetches: result.fetches,
          searches: result.searches,
          sources: result.sources,
          updatedAt: now.toISOString(),
        }
        spent.turns += result.turns
        spent.fetches += result.fetches
        spent.searches += result.searches
        spent.inputTokens += result.inputTokens
        spent.outputTokens += result.outputTokens
        // One retry within the run; a second stop leaves the session paused.
        if (attempt < 2) continue
        outcome = {
          seed,
          status: "paused",
          result: { ...result, ...spent },
          error: result.error ?? "budget",
        }
        break
      }

      if (result.status === "failed") {
        outcome = {
          seed,
          status: "failed",
          result: { ...result, ...spent },
          error: result.error,
        }
        break
      }

      // finished: verify, publish, commit.
      if (!result.draft) {
        outcome = { seed, status: "failed", result: { ...result, ...spent }, error: "no draft" }
        break
      }
      const verification = await verifyProgram({
        router,
        draft: result.draft,
        support: result.support,
        sources: result.sources,
        excerpts,
        researchProvider: result.provider ?? "gemini",
        promptsDir: config.promptsDir,
        today,
      })
      if (verification.passedFields.length === 0) {
        outcome = { seed, status: "failed", result, error: "no passed fields" }
        break
      }

      const draft: ProgramDraft = verification.fixes
        ? applyVerifierFixes(result.draft, verification.fixes)
        : result.draft
      const program = publishDraft({
        seed,
        draft,
        passedFields: verification.passedFields,
        sources: result.sources,
        existing,
        config,
        today,
        now,
      })
      publishedIds.push(program.programId)
      if (!dryRun) {
        // The audit trail first, so the per-scholarship commit stages both.
        const researchPath = writeResearchFile(config, program.programId, {
          programId: program.programId,
          seedId: seed.seedId,
          researchedAt: now.toISOString(),
          notes: result.notes,
          sources: result.sources,
          support: result.support,
          sectionSources: result.sectionSources,
          verifier: {
            ok: verification.ok,
            problems: verification.problems,
            fixes: verification.fixes,
            passedFields: verification.passedFields,
            provider: verification.provider,
            keyLabel: verification.keyLabel,
            warning: verification.warning,
          },
          usage: {
            turns: result.turns,
            fetches: result.fetches,
            searches: result.searches,
            inputTokens: result.inputTokens,
            outputTokens: result.outputTokens,
          },
        })
        writeProgramFile(program, config.dataDir)
        programs.set(program.programId, program)
        if (options.commit) {
          await commitQueue.commitScholarship({
            programId: program.programId,
            title: program.title,
            researchPath,
            statePath: config.statePath,
          })
        }
      }
      outcome = { seed, status: "published", result, error: null }
      break
    }

    return outcome
  }

  // Claim work synchronously first: every worker takes (and locks) its first
  // seed before any worker starts an async session, so two workers can never
  // dequeue the same program. Each worker then loops: take the next index,
  // run it, repeat.
  const claims: Array<ResearchSeed | "duplicate"> = []
  while (cursor < queue.length) {
    const seed = queue[cursor]
    cursor += 1
    if (seed === undefined) break
    const lockKey = seed.programId ?? normalizeUrlKey(seed.officialUrl)
    if (locks.has(lockKey)) {
      claims.push("duplicate")
      outcomes.push({ seed, status: "skipped", result: null, error: "duplicate-program" })
      continue
    }
    locks.add(lockKey)
    claims.push(seed)
  }

  async function worker(): Promise<void> {
    for (;;) {
      const claim = claims.shift()
      if (claim === undefined) return
      if (claim === "duplicate") continue
      if (Date.now() >= deadline) {
        outcomes.push({ seed: claim, status: "paused", result: null, error: "run-budget" })
        continue
      }
      const outcome = await runSeed(claim)
      outcomes.push(outcome)
    }
  }

  const workers: Promise<void>[] = []
  for (let i = 0; i < Math.max(1, Math.min(options.concurrency, seeds.length || 1)); i += 1) {
    workers.push(worker())
  }
  await Promise.all(workers)

  const published = publishedIds
  const failed = outcomes
    .filter((entry) => entry.status === "failed")
    .map((entry) => ({ item: entry.seed.seedId, error: entry.error ?? "failed" }))
  const paused = outcomes
    .filter((entry) => entry.status === "paused")
    .map((entry) => entry.seed.seedId)
  const skipped = outcomes
    .filter((entry) => entry.status === "skipped")
    .map((entry) => entry.error ?? "skipped")

  const sessions: RunReport["sessions"] = outcomes.map((entry) => ({
    seedId: entry.seed.seedId,
    programId: entry.seed.programId,
    status: entry.status,
    turns: entry.result?.turns ?? 0,
    fetches: entry.result?.fetches ?? 0,
    searches: entry.result?.searches ?? 0,
    inputTokens: entry.result?.inputTokens ?? 0,
    outputTokens: entry.result?.outputTokens ?? 0,
    error: entry.error,
  }))

  const status: RunStatus = failed.length > 0 && published.length === 0
    ? "failed"
    : paused.length > 0
      ? "paused"
      : "complete"

  const report: RunReport = {
    runId,
    startedAt,
    finishedAt: new Date().toISOString(),
    status,
    published: published.map((title) => title),
    unchanged: [],
    skipped,
    failed,
    paused,
    unhealthy: [],
    review: [],
    warnings: [],
    candidates: 0,
    leads: 0,
    promoted: 0,
    checked: outcomes.length,
    remaining: Math.max(0, queue.length - outcomes.length),
    sessions,
    sources: {},
    providers: {},
    discovery: null,
  }

  return {
    summary: {
      runId,
      status,
      published: report.published,
      unchanged: [],
      failed: failed.map((entry) => entry.item),
      paused,
      unhealthy: [],
      review: [],
      warnings: [],
      candidates: 0,
      leads: 0,
      promoted: 0,
      checked: outcomes.length,
      skipped,
      sessions,
    },
    report,
  }
}

export type { ProviderId }