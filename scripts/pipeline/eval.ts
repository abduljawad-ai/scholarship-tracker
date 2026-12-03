// Golden-fixture eval: replays recorded model output through the real
// extraction, validation, and merge code so a prompt or rule change that
// breaks trust fails here instead of in production.
import { existsSync, readFileSync } from "node:fs"
import path from "node:path"
import { pathToFileURL } from "node:url"
import { z } from "zod"
import { parseProgram } from "../../src/lib/schema"
import { runResearchSession } from "./agent/session"
import type { AgentTurnResponse, Observation, ProgramDraft, ResearchSeed } from "./agent/types"
import { loadConfig } from "./config"
import { parseCandidates, parseDiscoveryResponse } from "./discover"
import { parseExtraction, validateExtraction } from "./extract"
import { htmlToText } from "./html"
import { mergeExtraction } from "./publish"
import { RateLimitScheduler } from "./scheduler"
import { runSinglePass } from "./single-pass"
import { loadSources } from "./sources"
import { createMemoryStore, emptyState } from "./state"
import type { AiRequest, AiResponse, KeyLease, PageSnapshot, Router, SourceConfig } from "./types"

const IsoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "expected YYYY-MM-DD")

const ExpectSchema = z
  .object({
    invalid: z.boolean().optional(),
    cycles: z.number().int().min(0).optional(),
    cycleId: z.string().min(1).optional(),
    status: z.enum(["open", "upcoming", "closed", "archived"]).optional(),
    deadline: IsoDate.nullable().optional(),
    applyUrl: z.string().nullable().optional(),
    pages: z.number().int().min(0).optional(),
    scholarships: z.number().int().min(0).optional(),
    candidates: z.number().int().min(0).optional(),
  })
  .strict()

const CaseSchema = z
  .object({
    id: z.string().min(1),
    kind: z.enum(["extract", "discover"]),
    html: z.string().min(1),
    output: z.string().min(1),
    candidates: z.string().min(1).optional(),
    sourceId: z.string().min(1),
    /** Page the fixture was recorded from; defaults to the source's first pageUrl. */
    url: z.string().min(1).optional(),
    programId: z.string().min(1).optional(),
    today: IsoDate.optional(),
    expect: ExpectSchema,
  })
  .strict()

const ResearchPageSchema = z
  .object({
    url: z.string().min(1),
    html: z.string().min(1),
  })
  .strict()

/**
 * What a research fixture expects from a draft. The draft paths are checked
 * directly, so a fixture can prove the engine published nothing it could not
 * quote even before `publishDraft` runs.
 */
const ResearchExpectSchema = ExpectSchema.extend({
  statuses: z.array(z.enum(["open", "upcoming", "closed", "archived"])).optional(),
  deadlines: z.array(IsoDate.nullable()).optional(),
  applyUrls: z.array(z.string().nullable()).optional(),
  applicantStages: z.array(z.string().min(1)).optional(),
  fundedLevels: z.array(z.string().min(1)).optional(),
  monthlyStipend: z.number().nullable().optional(),
  packDeadlineFirst: z.boolean().optional(),
  /** Sentences that must reach the model prompt, proving the pack kept them. */
  packContains: z.array(z.string().min(1)).optional(),
  callsAtMost: z.number().int().min(1).optional(),
  fetches: z.number().int().min(0).optional(),
  quoteDrops: z.number().int().min(0).optional(),
})

const ResearchCaseSchema = z
  .object({
    id: z.string().min(1),
    kind: z.literal("research"),
    sourceId: z.string().min(1),
    /** Fixture pages, keyed by the URL the engine will request. */
    pages: z.array(ResearchPageSchema).min(1),
    /** Recorded route reply `{ "urls": [...] }`; omitted when one page suffices. */
    route: z.string().min(1).optional(),
    /** Recorded agent turns; the last one is the single-pass extract reply. */
    turns: z.string().min(1),
    /** Recorded verifier answer; defaults to a clean pass. */
    verify: z.string().min(1).optional(),
    /** Extra candidates (for example an aggregator hit) offered to the engine. */
    extraUrls: z.array(z.string().min(1)).optional(),
    expect: ResearchExpectSchema,
  })
  .strict()

const CasesFileSchema = z
  .object({
    version: z.literal(1),
    cases: z.array(z.union([ResearchCaseSchema, CaseSchema])),
  })
  .strict()

type EvalCase = z.infer<typeof CaseSchema>
type ResearchCase = z.infer<typeof ResearchCaseSchema>
type ResearchExpect = z.infer<typeof ResearchExpectSchema>

export interface EvalResult {
  passed: number
  failed: string[]
}

function snapshotFor(html: string, url: string): PageSnapshot {
  return {
    url,
    finalUrl: url,
    status: 200,
    contentType: "text/html",
    hash: "",
    text: htmlToText(html),
    html,
  }
}

function sourceFor(sources: SourceConfig[], sourceId: string): SourceConfig {
  const source = sources.find((entry) => entry.sourceId === sourceId)
  if (!source) throw new Error(`Unknown sourceId "${sourceId}" in cases.json`)
  return source
}

function checkExtract(entry: EvalCase, root: string, sources: SourceConfig[]): string[] {
  const problems: string[] = []
  if (!entry.today) {
    return ["extract case is missing today"]
  }
  const source = sourceFor(sources, entry.sourceId)
  const url = entry.url ?? source.pageUrls[0]!
  const snapshot = snapshotFor(
    readFileSync(path.join(root, "pipeline/fixtures", entry.html), "utf8"),
    url,
  )

  const extraction = parseExtraction(
    readFileSync(path.join(root, "pipeline/fixtures", entry.output), "utf8"),
  )
  const errors = validateExtraction(extraction, snapshot, source)

  if (entry.expect.invalid) {
    if (errors.length === 0) problems.push("expected the extraction to be rejected, but it validated")
    return problems
  }
  if (errors.length > 0) {
    problems.push(`extraction did not validate: ${errors.join("; ")}`)
    return problems
  }

  if (!entry.programId) {
    problems.push("extract case is missing programId")
    return problems
  }

  const programPath = path.join(root, "src/data/programs", `${entry.programId}.json`)
  if (!existsSync(programPath)) {
    problems.push(`missing program file ${entry.programId}.json`)
    return problems
  }

  const merged = mergeExtraction(
    // The eval checks the fixture's effect, not the live published cycles.
    // Start from the program's identity and guide, with no cycles.
    { ...parseProgram(JSON.parse(readFileSync(programPath, "utf8"))), cycles: [] },
    extraction,
    source,
    {
      today: entry.today,
      now: new Date(`${entry.today}T00:00:00.000Z`),
    },
  )

  const expect = entry.expect
  if (expect.cycles !== undefined && merged.cycles.length !== expect.cycles) {
    problems.push(`expected ${expect.cycles} cycles, got ${merged.cycles.length}`)
  }

  const cycle =
    expect.cycleId === undefined
      ? merged.cycles[0]
      : merged.cycles.find((item) => item.cycleId === expect.cycleId)
  if (expect.cycleId !== undefined && !cycle) {
    problems.push(`expected a cycle with cycleId "${expect.cycleId}"`)
    return problems
  }
  if (!cycle) return problems

  if (expect.status !== undefined && cycle.status !== expect.status) {
    problems.push(`expected status ${expect.status}, got ${cycle.status}`)
  }
  if (expect.deadline !== undefined && cycle.dates.deadline !== expect.deadline) {
    problems.push(`expected deadline ${expect.deadline ?? "null"}, got ${cycle.dates.deadline ?? "null"}`)
  }
  if (expect.applyUrl !== undefined && cycle.apply.url !== expect.applyUrl) {
    problems.push(`expected apply URL ${expect.applyUrl ?? "null"}, got ${cycle.apply.url ?? "null"}`)
  }

  return problems
}

function checkDiscover(entry: EvalCase, root: string): string[] {
  const problems: string[] = []
  const dir = path.join(root, "pipeline/fixtures")
  const pages = parseDiscoveryResponse(readFileSync(path.join(dir, entry.output), "utf8"))
  const scholarships = pages.filter((page) => page.isScholarship).length

  if (entry.expect.pages !== undefined && pages.length !== entry.expect.pages) {
    problems.push(`expected ${entry.expect.pages} pages, got ${pages.length}`)
  }
  if (entry.expect.scholarships !== undefined && scholarships !== entry.expect.scholarships) {
    problems.push(`expected ${entry.expect.scholarships} scholarships, got ${scholarships}`)
  }

  if (entry.candidates) {
    const queued = parseCandidates(readFileSync(path.join(dir, entry.candidates), "utf8"))
    if (entry.expect.candidates !== undefined && queued.length !== entry.expect.candidates) {
      problems.push(`expected ${entry.expect.candidates} queued candidates, got ${queued.length}`)
    }
  }

  return problems
}

interface ResearchRun {
  status: string
  error: string | null
  draft: ProgramDraft | null
  calls: number
  fetches: number
  quoteDrops: number
  pack: { chars: number; pages: number; deadlineFirst: boolean } | null
  /** Every prompt the run sent, so the fixture can prove the pack kept a fact. */
  requests: string[]
}

function fixtureJson<T>(root: string, name: string): T {
  return JSON.parse(readFileSync(path.join(root, "pipeline/fixtures", name), "utf8")) as T
}

function fixturePages(
  entry: ResearchCase,
  root: string,
): { byUrl: Map<string, Observation> } {
  const byUrl = new Map<string, Observation>()
  for (const page of entry.pages) {
    const html = readFileSync(path.join(root, "pipeline/fixtures", page.html), "utf8")
    const text = htmlToText(html)
    if (text.trim() === "") throw new Error(`fixture page ${page.html} has no text`)
    const observation: Observation = {
      url: page.url,
      finalUrl: page.url,
      status: 200,
      title: null,
      text,
      truncated: false,
    }
    byUrl.set(page.url, observation)
    byUrl.set(page.url.replace(/\/+$/, ""), observation)
  }
  return { byUrl }
}

function fixtureFetcher(byUrl: Map<string, Observation>) {
  return async (url: string): Promise<Observation> => {
    const page = byUrl.get(url) ?? byUrl.get(url.replace(/\/+$/, ""))
    if (!page) throw new Error(`no fixture page for ${url}`)
    return page
  }
}

function seedFor(source: SourceConfig): ResearchSeed {
  return {
    seedId: source.sourceId,
    programId: source.programId,
    title: source.provider,
    provider: source.provider,
    country: "Pakistan",
    officialUrl: source.pageUrls[0]!,
    officialHosts: source.officialHosts,
    pageUrls: source.pageUrls,
    indexUrls: source.indexUrls,
    sourceId: source.sourceId,
  }
}

function aiReply(body: unknown, lease: KeyLease): AiResponse {
  return {
    text: typeof body === "string" ? body : JSON.stringify(body),
    providerId: lease.providerId,
    model: lease.model,
    keyLabel: lease.label,
    usage: { inputTokens: 0, outputTokens: 0 },
  }
}

/** Replay the recorded turns through the tool loop. */
async function runLoop(
  entry: ResearchCase,
  source: SourceConfig,
  root: string,
): Promise<ResearchRun> {
  const config = loadConfig({ GEMINI_API_KEY: "eval-key" }, root)
  const store = createMemoryStore(emptyState())
  const scheduler = new RateLimitScheduler({ config, store })
  const { byUrl } = fixturePages(entry, root)
  const turns = fixtureJson<AgentTurnResponse[]>(root, entry.turns)
  const requests: string[] = []
  let index = 0

  const result = await runResearchSession({
    config,
    store,
    scheduler,
    fetchImpl: (async () => new Response("", { status: 200 })) as never,
    seed: seedFor(source),
    existing: null,
    budget: {
      turns: turns.length,
      fetches: 4,
      searches: 1,
      images: 0,
      inputTokens: 100_000,
      outputTokens: 40_000,
    },
    complete: async (request: AiRequest, lease: KeyLease): Promise<AiResponse> => {
      requests.push(request.user)
      const turn = turns[index]
      if (!turn) {
        throw new Error(`the loop asked for turn ${index + 1}; the fixture records ${turns.length}`)
      }
      index += 1
      return aiReply(turn, lease)
    },
    fetchPage: fixtureFetcher(byUrl),
  })

  return {
    status: result.status,
    error: result.error,
    draft: result.draft,
    calls: result.calls,
    fetches: result.fetches,
    quoteDrops: result.quoteDrops,
    pack: result.pack,
    requests,
  }
}

/**
 * Replay the last recorded turn as the single-pass extract reply. The route and
 * verifier replies are recorded separately, so the whole four-call path runs
 * through the real prefetch, pack, gate and verify code.
 */
async function runSingle(entry: ResearchCase, source: SourceConfig, root: string): Promise<ResearchRun> {
  const config = loadConfig(
    { GEMINI_API_KEY: "eval-key", PIPELINE_ENGINE: "single-pass" },
    root,
  )
  const store = createMemoryStore(emptyState())
  const scheduler = new RateLimitScheduler({ config, store })
  const { byUrl } = fixturePages(entry, root)
  const turns = fixtureJson<AgentTurnResponse[]>(root, entry.turns)
  const extract = turns[turns.length - 1]
  if (!extract) throw new Error("the fixture records no extract turn")
  const route = entry.route ? fixtureJson<unknown>(root, entry.route) : null
  const verify = entry.verify
    ? fixtureJson<unknown>(root, entry.verify)
    : { ok: true, problems: [], fixes: {} }
  const requests: string[] = []

  const router: Router = {
    available: () => ["gemini"],
    complete: async () => {
      throw new Error("eval: verification goes through the bounded router")
    },
  }

  const outcome = await runSinglePass({
    config,
    store,
    scheduler,
    router,
    fetchImpl: (async () => new Response("", { status: 200 })) as never,
    seed: seedFor(source),
    existing: null,
    extraUrls: entry.extraUrls,
    complete: async (request: AiRequest, lease: KeyLease): Promise<AiResponse> => {
      requests.push(request.user)
      if (request.task === "discover") return aiReply(route ?? { urls: [] }, lease)
      if (request.task === "verify") return aiReply(verify, lease)
      return aiReply(extract, lease)
    },
    fetchPage: fixtureFetcher(byUrl),
  })

  return {
    status: outcome.result.status,
    error: outcome.result.error,
    draft: outcome.result.draft,
    calls: outcome.result.calls,
    fetches: outcome.result.fetches,
    quoteDrops: outcome.result.quoteDrops,
    pack: outcome.result.pack,
    requests,
  }
}

function sameSet(left: string[], right: string[]): boolean {
  const a = [...new Set(left)].sort()
  const b = [...new Set(right)].sort()
  return a.length === b.length && a.every((value, index) => value === b[index])
}

function checkResearchRun(path: string, run: ResearchRun, expect: ResearchExpect): string[] {
  const problems: string[] = []
  const add = (message: string): void => {
    problems.push(`${path}: ${message}`)
  }

  if (run.status !== "finished") {
    add(`status ${run.status}${run.error ? ` (${run.error})` : ""}, expected finished`)
  }
  if (path === "single-pass" && run.calls > 4) {
    add(`used ${run.calls} provider calls; the ceiling is 4`)
  }
  if (expect.callsAtMost !== undefined && run.calls > expect.callsAtMost) {
    add(`used ${run.calls} provider calls, expected at most ${expect.callsAtMost}`)
  }
  if (expect.fetches !== undefined && run.fetches !== expect.fetches) {
    add(`read ${run.fetches} pages, expected ${expect.fetches}`)
  }
  if (expect.quoteDrops !== undefined && run.quoteDrops !== expect.quoteDrops) {
    add(`dropped ${run.quoteDrops} unsupported facts, expected ${expect.quoteDrops}`)
  }
  if (
    expect.packDeadlineFirst !== undefined &&
    run.pack?.deadlineFirst !== expect.packDeadlineFirst
  ) {
    add(
      `pack deadlineFirst is ${run.pack?.deadlineFirst ?? "unset"}, expected ${expect.packDeadlineFirst}`,
    )
  }
  for (const needle of expect.packContains ?? []) {
    if (!run.requests.some((user) => user.includes(needle))) {
      add(`no model prompt contained "${needle}"`)
    }
  }

  const draft = run.draft
  if (!draft) {
    add("no draft")
    return problems
  }

  if (expect.cycles !== undefined && draft.cycles.length !== expect.cycles) {
    add(`expected ${expect.cycles} cycles, got ${draft.cycles.length}`)
  }
  for (const [index, expected] of (expect.statuses ?? []).entries()) {
    const actual = draft.cycles[index]?.status ?? null
    if (actual !== expected) add(`cycle ${index} status ${actual ?? "null"}, expected ${expected}`)
  }
  for (const [index, expected] of (expect.deadlines ?? []).entries()) {
    const actual = draft.cycles[index]?.dates.deadline ?? null
    if (actual !== expected) add(`cycle ${index} deadline ${actual ?? "null"}, expected ${expected ?? "null"}`)
  }
  for (const [index, expected] of (expect.applyUrls ?? []).entries()) {
    const actual = draft.cycles[index]?.apply.url ?? null
    if (actual !== expected) add(`cycle ${index} apply URL ${actual ?? "null"}, expected ${expected ?? "null"}`)
  }

  const first = draft.cycles[0]
  if (expect.status !== undefined && first?.status !== expect.status) {
    add(`first cycle status ${first?.status ?? "missing"}, expected ${expect.status}`)
  }
  if (expect.deadline !== undefined && (first?.dates.deadline ?? null) !== expect.deadline) {
    add(`first cycle deadline ${first?.dates.deadline ?? "null"}, expected ${expect.deadline ?? "null"}`)
  }
  if (expect.applyUrl !== undefined && (first?.apply.url ?? null) !== expect.applyUrl) {
    add(`first cycle apply URL ${first?.apply.url ?? "null"}, expected ${expect.applyUrl ?? "null"}`)
  }
  if (expect.applicantStages !== undefined && !sameSet(draft.applicantStages, expect.applicantStages)) {
    add(`applicantStages ${JSON.stringify(draft.applicantStages)}, expected ${JSON.stringify(expect.applicantStages)}`)
  }
  if (expect.fundedLevels !== undefined && !sameSet(draft.fundedLevels, expect.fundedLevels)) {
    add(`fundedLevels ${JSON.stringify(draft.fundedLevels)}, expected ${JSON.stringify(expect.fundedLevels)}`)
  }
  if (
    expect.monthlyStipend !== undefined &&
    draft.funding.monthlyStipend !== expect.monthlyStipend
  ) {
    add(
      `monthlyStipend ${draft.funding.monthlyStipend ?? "null"}, expected ${expect.monthlyStipend ?? "null"}`,
    )
  }

  return problems
}

async function checkResearch(
  entry: ResearchCase,
  source: SourceConfig,
  root: string,
): Promise<string[]> {
  const [loop, single] = await Promise.all([
    runLoop(entry, source, root),
    runSingle(entry, source, root),
  ])
  return [
    ...checkResearchRun("loop", loop, entry.expect),
    ...checkResearchRun("single-pass", single, entry.expect),
  ]
}

/** Replay every committed fixture. Returns the pass count and failing case ids. */
export async function runEval(root: string = process.cwd()): Promise<EvalResult> {
  const casesPath = path.join(root, "pipeline/fixtures/cases.json")
  const parsed = CasesFileSchema.safeParse(JSON.parse(readFileSync(casesPath, "utf8")))
  if (!parsed.success) {
    return { passed: 0, failed: [`cases.json: ${parsed.error.message}`] }
  }

  const config = loadConfig({}, root)
  const sources = loadSources(config.registryPath)

  let passed = 0
  const failed: string[] = []

  for (const entry of parsed.data.cases) {
    let problems: string[]
    try {
      if (entry.kind === "research") {
        problems = await checkResearch(entry, sourceFor(sources, entry.sourceId), root)
      } else {
        problems =
          entry.kind === "extract" ? checkExtract(entry, root, sources) : checkDiscover(entry, root)
      }
    } catch (err) {
      problems = [err instanceof Error ? err.message : String(err)]
    }

    if (problems.length === 0) {
      passed += 1
      console.log(`PASS ${entry.id}`)
    } else {
      failed.push(entry.id)
      console.log(`FAIL ${entry.id}`)
      for (const problem of problems) console.log(`     - ${problem}`)
    }
  }

  return { passed, failed }
}

const invokedDirectly =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href

if (invokedDirectly) {
  const result = await runEval()
  console.log(`\n${result.passed} passed, ${result.failed.length} failed`)
  if (result.failed.length > 0) process.exitCode = 1
}