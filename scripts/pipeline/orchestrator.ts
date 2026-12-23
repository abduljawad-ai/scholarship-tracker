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
  ResearchCheckpoint,
  ResearchResult,
  ResearchSeed,
  SourceNote,
} from "./agent/types"
import { createCommitQueue } from "./commit"
import { loadCandidates } from "./discover"
import type { FetchLike } from "./http"
import { publishDraft, writeProgramFile } from "./publish"
import { classifyHost, normalizeUrlKey } from "./provenance"
import { recheckProgram, retryHoldDays } from "./recheck"
import { RateLimitScheduler } from "./scheduler"
import { loadSourcesWithDiscovered } from "./sources"
import {
  createFileStore,
  createMemoryStore,
  findSession,
  pruneState,
  saveSession,
  startOrResumeRun,
  type StateStore,
} from "./state"
import type {
  Candidate,
  PipelineConfig,
  ProviderId,
  Router,
  RunReport,
  RunStatus,
  RunSummary,
  SessionCheckpoint,
} from "./types"
import { runSinglePass } from "./single-pass"
import { applyVerifierFixes, verifyProgram, type VerifyResult } from "./verifier"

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
  /** Re-research even a fresh, unchanged published scholarship. */
  forceResearch?: boolean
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

/** A registry source id is already unique; keep it URL-safe as a program id. */
function programIdForSource(sourceId: string): string {
  const slug = sourceId
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
  return slug || "program"
}

/**
 * A discovered page must look like a scholarship a Pakistani can use. The
 * classifier can mistake an official notice (referee guidance, "how to
 * postpone an award") for a scholarship; such a draft carries no funding,
 * level, stage, date or apply link. A page that lists only other nationalities
 * is not for this tracker either.
 */
export function discoveredProgramProblem(program: Program, now: Date): string | null {
  // A new discovery that has been closed for over a year is history, not an
  // opportunity. This catches stale practicum and course pages whose title
  // still names a recent year.
  const oneYearAgo = new Date(now.getTime() - 365 * 86_400_000).toISOString().slice(0, 10)
  const dates = program.cycles
    .flatMap((cycle) => [cycle.dates.opens, cycle.dates.deadline])
    .filter((value): value is string => value !== null)
  const liveCycle = program.cycles.some(
    (cycle) => cycle.status === "open" || cycle.status === "upcoming",
  )
  if (!liveCycle && dates.length > 0 && dates.every((date) => date < oneYearAgo)) {
    return "discovered page is out of date"
  }

  // A date is not a scholarship. A page that only says "applications close"
  // publishes as a shell, so require a level, a stage, a grade, a funding type
  // or a named benefit.
  const substantive =
    program.fundedLevels.length > 0 ||
    program.applicantStages.length > 0 ||
    (program.grades?.length ?? 0) > 0 ||
    program.funding.type !== "unknown" ||
    (program.funding.otherBenefits?.length ?? 0) > 0
  if (!substantive) return "discovered page has no scholarship evidence"

  // A stale page ("2024-25") is not an opportunity for next year.
  const years = [...program.title.matchAll(/\b(20\d{2})\b/g)].map((match) => Number(match[1]))
  if (years.length > 0 && Math.max(...years) < now.getUTCFullYear() - 1) {
    return "discovered page is out of date"
  }

  const open = program.eligibility.nationalities
  const worldwide = /^(pk|pakistan|global|international|worldwide|all|any)$/i
  if (open.length > 0 && !open.some((value) => worldwide.test(value.trim()))) {
    return "discovered page is not open to Pakistani applicants"
  }
  return null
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
  const byId = new Map(programs.map((program) => [program.programId, program]))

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

    const officialUrl = source.pageUrls[0] ?? source.indexUrls[0] ?? ""
    // A registry source is one scholarship. Its id must never come from the
    // provider name: several HEC scholarships share that name and used to
    // overwrite one program file. A published program at the same URL keeps
    // its existing id (the tracker stores it); otherwise the source id is the
    // stable identity.
    const urlProgram = byUrl.get(normalizeUrlKey(officialUrl)) ?? null
    const existing = source.programId
      ? byId.get(source.programId) ?? urlProgram
      : urlProgram
    const programId = source.programId ?? existing?.programId ?? programIdForSource(source.sourceId)

    push({
      seedId: source.sourceId,
      programId,
      title: existing?.title ?? source.provider,
      provider: source.provider,
      country: existing?.country ?? null,
      officialUrl,
      officialHosts: source.officialHosts,
      pageUrls: source.pageUrls,
      indexUrls: source.indexUrls,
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
    // Hosts the curated registry already trusts; a candidate on any other host
    // is a reported (unverified) listing, never a verified one.
    const officialHosts = new Set(
      sources.flatMap((source) => source.officialHosts.map((host) => host.toLowerCase())),
    )
    for (const candidate of candidates) {
      if (candidate.status !== "pending-review") continue
      const host = hostOf(candidate.officialUrl).toLowerCase()
      const isOfficial = [...officialHosts].some(
        (entry) => host === entry || host.endsWith(`.${entry}`),
      )
      push({
        seedId: `candidate:${candidate.candidateId}`,
        // The candidate id is already a unique slug. Without it a new program
        // fell back to the source id ("search") and every candidate published
        // into the same file.
        programId: candidate.candidateId,
        title: candidate.title,
        provider: candidate.provider,
        country: candidate.country,
        officialUrl: candidate.officialUrl,
        officialHosts: [hostOf(candidate.officialUrl)],
        sourceId: candidate.sourceId,
        verification: isOfficial ? "verified" : "unverified",
        discovered: true,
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

/** The four-call ceiling: 3 research/finalize calls plus 1 verification. */
const AGENT_BUDGETS: Record<PipelineConfig["profile"], AgentBudget> = {
  steady: { ...DEFAULT_BUDGET, turns: 3, fetches: 4, searches: 2 },
  boost: { ...DEFAULT_BUDGET, turns: 3, fetches: 6, searches: 3 },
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

/** Rebuild the agent's source notes from a resumed session's URL list. */
function sourceNotesFrom(urls: string[], seed: ResearchSeed): SourceNote[] {
  return urls.map((url) => ({
    url,
    title: null,
    parentUrl: null,
    class: classifyHost(url, seed.officialHosts),
  }))
}

interface SessionOutcome {
  seed: ResearchSeed
  /** The matched or newly created program, known once the session resolves it. */
  programId: string | null
  status: "published" | "unchanged" | "failed" | "blocked" | "paused" | "skipped"
  result: ResearchResult | null
  error: string | null
  verification: SessionCheckpoint["verification"]
  verifier: {
    provider: string
    keyLabel: string | null
    warning: string | null
    /** False when verification used the same vendor as extraction. */
    independent: boolean
  } | null
  commit: { sha: string | null; error: string | null } | null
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

  const state = startOrResumeRun(store.get(), runId, startedAt)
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
  const warnings: string[] = []
  const queue = [...seeds]
  const deadline = Date.now() + options.runBudgetMs
  const locks = new Set<string>()
  let cursor = 0

  /** Merge a finished attempt into the durable session record. */
  function addUsage(base: SessionCheckpoint, result: ResearchResult): SessionCheckpoint {
    return {
      ...base,
      notes: result.notes.length > 0 ? result.notes : base.notes,
      sources: result.sources.length > 0 ? result.sources.map((note) => note.url) : base.sources,
      sourceHashes: { ...base.sourceHashes, ...result.sourceHashes },
      turns: base.turns + result.turns,
      fetches: base.fetches + result.fetches,
      searches: base.searches + result.searches,
      inputTokens: base.inputTokens + result.inputTokens,
      outputTokens: base.outputTokens + result.outputTokens,
      updatedAt: now.toISOString(),
    }
  }

  /** State writes are synchronous, so two workers can never lose an update. */
  function persistSession(session: SessionCheckpoint): SessionCheckpoint {
    const next = saveSession(store.get(), session)
    store.set(next)
    return session
  }

  async function runSeed(seed: ResearchSeed): Promise<SessionOutcome> {
    const existing = matchProgram(seed, programs)
    const programId = existing?.programId ?? seed.programId
    const stored = findSession(store.get(), programId, seed.seedId)

    // A fresh, unchanged published scholarship costs four fetches, no tokens.
    if (existing !== null && !options.forceResearch && stored?.status === "published") {
      const recheck = await recheckProgram({
        program: existing,
        checkpoint: stored,
        now,
        recheckDays: config.recheckDays,
        recheckClosedDays: config.recheckClosedDays,
        recheckNearDays: config.recheckNearDays,
        force: false,
        fetchImpl,
        userAgent: config.userAgent,
      })
      warnings.push(...recheck.warnings)
      if (!recheck.research) {
        return {
          seed,
          programId,
          status: "skipped",
          result: null,
          error: "fresh",
          verification: stored.verification,
          verifier: null,
          commit: null,
        }
      }
    }

    // A publish-clean session that keeps failing at the source costs one
    // attempt a run forever. Hold it for a growing window instead.
    const holdDays = stored === null ? 0 : retryHoldDays(stored.status, stored.attempts)
    if (stored !== null && holdDays > 0) {
      const heldMs = now.getTime() - Date.parse(stored.updatedAt)
      if (!Number.isNaN(heldMs) && heldMs < holdDays * 24 * 60 * 60_000) {
        return {
          seed,
          programId,
          status: "skipped",
          result: null,
          error: `held ${holdDays}d after ${stored.attempts} attempts`,
          verification: stored.verification,
          verifier: null,
          commit: null,
        }
      }
    }

    let session: SessionCheckpoint = {
      seedId: seed.seedId,
      programId,
      status: "researching",
      verification: stored?.verification ?? null,
      passedFields: stored?.passedFields ?? [],
      attempts: (stored?.attempts ?? 0) + 1,
      notes: stored?.notes ?? null,
      sources: stored?.sources ?? [],
      sourceHashes: stored?.sourceHashes ?? {},
      lastResearchedAt: stored?.lastResearchedAt ?? null,
      turns: stored?.turns ?? 0,
      fetches: stored?.fetches ?? 0,
      searches: stored?.searches ?? 0,
      inputTokens: stored?.inputTokens ?? 0,
      outputTokens: stored?.outputTokens ?? 0,
      lastError: null,
      updatedAt: now.toISOString(),
    }
    persistSession(session)

    // A paused session resumes from its notes with a fresh bounded budget.
    let checkpoint: ResearchCheckpoint | undefined
    if (
      stored !== null &&
      (stored.status === "paused" ||
        stored.status === "researching" ||
        stored.status === "verifying") &&
      (stored.notes ?? "") !== ""
    ) {
      checkpoint = {
        seedId: seed.seedId,
        notes: stored.notes ?? "",
        turns: 0,
        fetches: 0,
        searches: 0,
        sources: sourceNotesFrom(stored.sources, seed),
        updatedAt: stored.updatedAt,
      }
    }

    let attempt = 0
    let outcome: SessionOutcome = {
      seed,
      programId,
      status: "failed",
      result: null,
      error: "unknown",
      verification: null,
      verifier: null,
      commit: null,
    }
    const spent = { turns: 0, calls: 0, fetches: 0, searches: 0, inputTokens: 0, outputTokens: 0 }
    // The single-pass engine verifies inside its own four-call budget, so the
    // orchestrator must not pay for a second verification.
    let readyVerification: VerifyResult | null = null

    while (attempt < 2) {
      attempt += 1
      let result: ResearchResult
      try {
        if (config.engine === "single-pass") {
          const single = await runSinglePass({
            config,
            store,
            scheduler,
            fetchImpl,
            seed,
            existing,
            router,
            checkpoint,
            complete: options.complete,
            fetchPage: options.fetchPage,
          })
          result = single.result
          readyVerification = single.verification
        } else {
          readyVerification = null
          result = await runResearchSession({
            config,
            store,
            scheduler,
            fetchImpl,
            seed,
            existing,
            router,
            budget:
              attempt === 1
                ? (options.budget ?? AGENT_BUDGETS[config.profile])
                : {
                    ...(options.budget ?? AGENT_BUDGETS[config.profile]),
                    // A resumed session must re-read at least one page before it
                    // can quote anything; one turn alone could only finish blind.
                    turns: 3,
                    fetches: 2,
                    searches: 0,
                  },
            checkpoint,
            complete: options.complete,
            fetchPage: options.fetchPage,
            search: options.search,
          })
        }
      } catch (err) {
        session = {
          ...session,
          status: "failed",
          lastError: err instanceof Error ? err.message : String(err),
          updatedAt: now.toISOString(),
        }
        persistSession(session)
        outcome = {
          seed,
          programId,
          status: "failed",
          result: null,
          error: session.lastError,
          verification: session.verification,
          verifier: null,
          commit: null,
        }
        break
      }

      spent.turns += result.turns
      spent.calls += result.calls
      spent.fetches += result.fetches
      spent.searches += result.searches
      spent.inputTokens += result.inputTokens
      spent.outputTokens += result.outputTokens
      const withSpent: ResearchResult = { ...result, ...spent }

      if (result.status === "budget") {
        session = addUsage(session, result)
        session.status = "paused"
        session.lastError = result.error ?? "budget"
        session.updatedAt = now.toISOString()
        persistSession(session)
        // One retry within the run; a second stop leaves the session paused.
        if (attempt < 2) {
          checkpoint = {
            seedId: seed.seedId,
            notes: session.notes ?? "",
            turns: 0,
            fetches: 0,
            searches: 0,
            sources: sourceNotesFrom(session.sources, seed),
            updatedAt: session.updatedAt,
          }
          continue
        }
        outcome = {
          seed,
          programId,
          status: "paused",
          result: withSpent,
          error: result.error ?? "budget",
          verification: session.verification,
          verifier: null,
          commit: null,
        }
        break
      }

      if (result.status === "blocked") {
        session = addUsage(session, result)
        session.status = "blocked"
        session.lastError = result.error
        session.updatedAt = now.toISOString()
        persistSession(session)
        // The host was unreachable or refused the read. A second attempt in the
        // same run would hit the same wall, so leave it for the next run.
        outcome = {
          seed,
          programId,
          status: "blocked",
          result: withSpent,
          error: result.error,
          verification: session.verification,
          verifier: null,
          commit: null,
        }
        break
      }

      if (result.status === "failed") {
        session = addUsage(session, result)
        session.status = "failed"
        session.lastError = result.error
        session.updatedAt = now.toISOString()
        persistSession(session)
        outcome = {
          seed,
          programId,
          status: "failed",
          result: withSpent,
          error: result.error,
          verification: session.verification,
          verifier: null,
          commit: null,
        }
        break
      }

      // finished: verify, publish, commit.
      if (!result.draft) {
        session = addUsage(session, result)
        session.status = "failed"
        session.lastError = "no draft"
        persistSession(session)
        outcome = {
          seed,
          programId,
          status: "failed",
          result: withSpent,
          error: "no draft",
          verification: session.verification,
          verifier: null,
          commit: null,
        }
        break
      }

      session = addUsage(session, result)
      session.status = "verifying"
      persistSession(session)

      // Verification must never take the whole run down: a malformed verifier
      // answer fails this scholarship, not the other 88 sessions.
      let verification: VerifyResult
      if (readyVerification) {
        verification = readyVerification
      } else {
        try {
          verification = await verifyProgram({
            router,
            draft: result.draft,
            support: result.support,
            sources: result.sources,
            excerpts: result.pages,
            researchProvider: result.provider ?? "gemini",
            promptsDir: config.promptsDir,
            today,
          })
        } catch (err) {
          verification = {
            ok: false,
            problems: [],
            fixes: {},
            passedFields: [],
            provider: result.provider ?? "gemini",
            keyLabel: null,
            warning: `verify crashed: ${err instanceof Error ? err.message : String(err)}`,
            independent: false,
            turns: 0,
          }
        }
      }
      const verifier = {
        provider: verification.provider,
        keyLabel: verification.keyLabel,
        warning: verification.warning,
        independent: verification.independent,
      }
      if (process.env.PIPELINE_DEBUG) {
        console.error(
          `[verify ${seed.seedId}] ok=${verification.ok} passed=${verification.passedFields.join(",") || "(none)"} warning=${verification.warning ?? "-"} problems=${JSON.stringify(verification.problems)}`,
        )
      }
      // Set when a no-passed-fields draft is published to the unverified tier.
      let unverified = false
      // An existing record never falls through to the unverified tier on a
      // zero-pass draft: publishDraft keeps the stored facts when no field
      // passed. Only a brand-new program is shown, badged, as unverified.
      if (verification.passedFields.length === 0 && existing === null) {
        // Fail-closed for verified facts, but a draft the verifier actually ran
        // against a real source is still worth showing — as an unverified
        // listing, clearly badged, never as confirmed fact. A verifier crash
        // (warning set) means it never looked, so that still fails; a draft with
        // no title/provider identity is an empty card and does not publish.
        const hasSource = result.sources.some((note) => note.url.startsWith("https://"))
        const draft0 = verification.fixes
          ? applyVerifierFixes(result.draft, verification.fixes)
          : result.draft
        // Verifier fixes can clear a scalar, so re-read both identity fields
        // defensively; a null title or provider is an empty card, not a crash.
        const hasIdentity =
          (draft0.title ?? "").trim().length > 0 && (draft0.provider ?? "").trim().length > 0
        // A "same-provider-key" warning still means the verifier ran; only a
        // crash / no-verifier / no-excerpt warning means it never looked.
        const w = verification.warning
        const ran = w === undefined || w === null || w === "same-provider-key"
        if (!ran || !hasSource || !hasIdentity) {
          session.verification = "failed"
          session.status = "failed"
          session.lastError = "no passed fields"
          session.updatedAt = now.toISOString()
          persistSession(session)
          outcome = {
            seed,
            programId,
            status: "failed",
            result: withSpent,
            error: "no passed fields",
            verification: "failed",
            verifier,
            commit: null,
          }
          break
        }
        // Fall through to publish as unverified below.
        verification = { ...verification, passedFields: [], fixes: {} }
        unverified = true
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
        verification:
          unverified || (seed.verification === "unverified" && verification.passedFields.length > 0)
            ? "unverified"
            : undefined,
      })
      const discoveryProblem = seed.discovered ? discoveredProgramProblem(program, now) : null
      if (discoveryProblem !== null) {
        session.status = "failed"
        session.verification = "failed"
        session.lastError = discoveryProblem
        session.updatedAt = now.toISOString()
        persistSession(session)
        outcome = {
          seed,
          programId: program.programId,
          status: "failed",
          result: withSpent,
          error: discoveryProblem,
          verification: "failed",
          verifier,
          commit: null,
        }
        break
      }
      publishedIds.push(program.programId)
      let commit: { sha: string | null; error: string | null } | null = null
      if (!dryRun) {
        // The audit trail first, so the per-scholarship commit stages both.
        const researchPath = writeResearchFile(config, program.programId, {
          programId: program.programId,
          seedId: seed.seedId,
          researchedAt: now.toISOString(),
          notes: result.notes,
          sources: result.sources,
          support: result.support,
          verifier: {
            ok: verification.ok,
            problems: verification.problems,
            fixes: verification.fixes,
            passedFields: verification.passedFields,
            provider: verification.provider,
            keyLabel: verification.keyLabel,
            warning: verification.warning,
            independent: verification.independent,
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
        session.programId = program.programId
        session.status = "published"
        session.verification = verification.ok ? "passed" : "partial"
        session.passedFields = verification.passedFields
        session.lastResearchedAt = now.toISOString()
        session.lastError = null
        session.updatedAt = now.toISOString()
        persistSession(session)
        if (options.commit) {
          commit = await commitQueue.commitScholarship({
            programId: program.programId,
            title: program.title,
            researchPath,
            statePath: config.statePath,
          })
        }
      } else {
        session.status = "published"
        session.verification = verification.ok ? "passed" : "partial"
        session.passedFields = verification.passedFields
        session.lastResearchedAt = now.toISOString()
        session.updatedAt = now.toISOString()
        persistSession(session)
      }
      outcome = {
        seed,
        programId: program.programId,
        status: "published",
        result: withSpent,
        error: null,
        verification: session.verification,
        verifier,
        commit,
      }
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
      outcomes.push({
        seed,
        programId: seed.programId,
        status: "skipped",
        result: null,
        error: "duplicate-program",
        verification: null,
        verifier: null,
        commit: null,
      })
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
        outcomes.push({
          seed: claim,
          programId: claim.programId,
          status: "paused",
          result: null,
          error: "run-budget",
          verification: null,
          verifier: null,
          commit: null,
        })
        continue
      }
      // One bad scholarship must never abort the batch: record the failure
      // and let the other sessions finish.
      let outcome: SessionOutcome
      try {
        outcome = await runSeed(claim)
      } catch (err) {
        outcome = {
          seed: claim,
          programId: claim.programId,
          status: "failed",
          result: null,
          error: err instanceof Error ? err.message : String(err),
          verification: null,
          verifier: null,
          commit: null,
        }
      }
      outcomes.push(outcome)
    }
  }

  const workers: Promise<void>[] = []
  for (let i = 0; i < Math.max(1, Math.min(options.concurrency, seeds.length || 1)); i += 1) {
    workers.push(worker())
  }
  await Promise.all(workers)

  // Push any commits batched during the run (every pushEvery). Runs on every
  // normal outcome — success, paused, failed, or budget — so no completed
  // scholarship is left unpushed when a run stops early on quota.
  await commitQueue.flush()

  // Keep state.json bounded: old page/provider history and finished sessions.
  store.set(pruneState(store.get(), now))

  const published = publishedIds
  const failed = outcomes
    .filter((entry) => entry.status === "failed")
    .map((entry) => ({ item: entry.seed.seedId, error: entry.error ?? "failed" }))
  const paused = outcomes
    .filter((entry) => entry.status === "paused")
    .map((entry) => entry.seed.seedId)
  const blocked = outcomes
    .filter((entry) => entry.status === "blocked")
    .map((entry) => entry.seed.seedId)
  const skipped = outcomes
    .filter((entry) => entry.status === "skipped")
    .map((entry) => entry.error ?? "skipped")

  const sessions: RunReport["sessions"] = outcomes.map((entry) => {
    const keys = [entry.result?.keyLabel, entry.verifier?.keyLabel].filter(
      (label): label is string => typeof label === "string" && label.length > 0,
    )
    return {
      seedId: entry.seed.seedId,
      programId: entry.programId,
      status: entry.status,
      verification: entry.verification,
      turns: entry.result?.turns ?? 0,
      calls: entry.result?.calls ?? 0,
      retries: Math.max(0, (entry.result?.calls ?? 0) - (entry.result?.turns ?? 0)),
      fetches: entry.result?.fetches ?? 0,
      searches: entry.result?.searches ?? 0,
      inputTokens: entry.result?.inputTokens ?? 0,
      outputTokens: entry.result?.outputTokens ?? 0,
      packChars: entry.result?.pack?.chars ?? null,
      packPages: entry.result?.pack?.pages ?? null,
      deadlineWindowFirst: entry.result?.pack?.deadlineFirst ?? null,
      quoteDrops: entry.result?.quoteDrops ?? 0,
      keys: [...new Set(keys)],
      verificationProvider: entry.verifier?.provider ?? null,
      verificationIndependent: entry.verifier?.independent ?? null,
      verifier: entry.verifier,
      commit: entry.commit,
      error: entry.error,
    }
  })

  // A blocked source is not actionable, but a run that published nothing is
  // still a failed run: the site would show yesterday's date again.
  const status: RunStatus =
    published.length === 0 && (failed.length > 0 || blocked.length > 0)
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
    blocked,
    paused,
    unhealthy: [],
    review: [],
    warnings,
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
      warnings,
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