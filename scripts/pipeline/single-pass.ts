// The single-pass engine: prefetch the official candidates, pack the pages
// deadline-first, extract one draft, verify it, and repair at most once.
// Every provider request is counted against a hard ceiling of four, retries
// included; the loop stays the default until the eval record says otherwise.
import { todayInPakistan } from "../../src/lib/cycle-status"
import { askOnce, type AskDeps, type CompleteWithLease } from "./ask"
import { createAgentTools } from "./agent/tools"
import { buildFinalizeRequest, parseAgentTurn, TURN_RESPONSE_SCHEMA } from "./agent/prompt"
import { gateDraft } from "./gate"
import { toJsonSchema } from "./json-schema"
import { packPages } from "./pack"
import { fetchCandidates, officialCandidates, type FetchPage } from "./prefetch"
import { hostAllowed } from "./provenance"
import { scraperFor } from "./scrapers/registry"
import { loadPrompt, renderPrompt } from "./prompts"
import { ProvidersExhaustedError } from "./router"
import { buildDateShortlist } from "./scan"
import { normalizeUrl } from "./text"
import { applyVerifierFixes, verifyProgram, type VerifyResult } from "./verifier"
import type { RateLimitScheduler } from "./scheduler"
import type { StateStore } from "./state"
import type {
  Observation,
  ProgramDraft,
  ResearchCheckpoint,
  ResearchResult,
  ResearchSeed,
} from "./agent/types"
import type { Program } from "../../src/lib/schema"
import type { AiRequest, PipelineConfig, Router } from "./types"
import { z } from "zod"

/** Four provider requests per scholarship: route, extract, verify, repair. */
export const MAX_PROVIDER_CALLS = 4

const RouteSchema = z.object({ urls: z.array(z.string().min(1)) }).strict()
const ROUTE_RESPONSE_SCHEMA = toJsonSchema(RouteSchema)

export interface SinglePassDeps {
  config: PipelineConfig
  store: StateStore
  scheduler: RateLimitScheduler
  fetchImpl?: Parameters<typeof createAgentTools>[0]["fetchImpl"]
  seed: ResearchSeed
  existing: Program | null
  router: Router
  checkpoint?: ResearchCheckpoint
  /** Test hook: one provider request on an already leased key. */
  complete?: CompleteWithLease
  /** Test hook: fetch one page. */
  fetchPage?: FetchPage
  /** Hard ceiling override for tests; production uses four. */
  maxCalls?: number
  /** Extra official URLs (search hits) to consider as candidates. */
  extraUrls?: string[]
}

export interface SinglePassOutcome {
  result: ResearchResult
  /** Null when no draft survived, so the orchestrator publishes nothing new. */
  verification: VerifyResult | null
}

function emptyResult(deps: SinglePassDeps): ResearchResult {
  return {
    status: "failed",
    notes: deps.checkpoint?.notes ?? "",
    sources: deps.checkpoint?.sources ?? [],
    pages: [],
    sourceHashes: {},
    draft: null,
    support: [],
    turns: 0,
    calls: 0,
    fetches: 0,
    searches: 0,
    inputTokens: 0,
    outputTokens: 0,
    pack: null,
    quoteDrops: 0,
    warnings: [],
    error: null,
    provider: null,
    keyLabel: null,
  }
}

/** Tolerant JSON object parse; the schema still has the final say. */
function parseObject(text: string): unknown {
  const cleaned = text.replace(/```(?:json)?/gi, "").trim()
  const start = cleaned.indexOf("{")
  const end = cleaned.lastIndexOf("}")
  if (start === -1 || end <= start) throw new Error("route reply is not a JSON object")
  return JSON.parse(cleaned.slice(start, end + 1))
}

export async function runSinglePass(deps: SinglePassDeps): Promise<SinglePassOutcome> {
  const { config, seed } = deps
  const result = emptyResult(deps)
  const maxCalls = deps.maxCalls ?? MAX_PROVIDER_CALLS
  const excludeKeys: string[] = []
  const keyFailures = new Map<string, number>()

  const askDeps: AskDeps = {
    config,
    scheduler: deps.scheduler,
    fetchImpl: deps.fetchImpl,
    seedId: seed.seedId,
    complete: deps.complete,
    excludeKeys,
    keyFailures,
  }

  /** Count one provider request; returns false when the ceiling is reached. */
  const spend = (): boolean => {
    if (result.calls >= maxCalls) return false
    result.calls += 1
    return true
  }

  const recordUsage = (
    response: { usage?: { inputTokens?: number; outputTokens?: number }; warning?: string },
    asTurn = true,
  ): void => {
    if (asTurn) result.turns += 1
    result.inputTokens += response.usage?.inputTokens ?? 0
    result.outputTokens += response.usage?.outputTokens ?? 0
    if (response.warning) result.warnings.push(response.warning)
  }

  const fail = (status: ResearchResult["status"], error: string): SinglePassOutcome => {
    result.status = status
    result.error = error
    return { result, verification: null }
  }

  // The verifier and the image reader go through this adapter so every request
  // they make is counted and capped, not just the extractor's.
  const boundedRouter: Router = {
    available: (task, exclude) => deps.router.available(task, exclude),
    complete: async (request: AiRequest): Promise<Awaited<ReturnType<Router["complete"]>>> => {
      let lastError: unknown = null
      // Two attempts at most: a failed request is already budget spend, and a
      // verifier that cannot run must fail closed rather than eat the seed.
      for (let attempt = 0; attempt < 2; attempt += 1) {
        if (!spend()) break
        const outcome = await askOnce(askDeps, request, request.maxOutputTokens)
        if (outcome.ok) {
          // Tokens yes, turn no: verification is counted from its own reply
          // below, and an image read is not a research turn.
          recordUsage(outcome.response, false)
          return outcome.response
        }
        if (outcome.kind === "capacity") {
          result.calls -= 1
          lastError = new Error(outcome.message)
          break
        }
        lastError = outcome.error
      }
      throw new ProvidersExhaustedError(
        lastError instanceof Error ? lastError.message : "no provider request left",
      )
    },
  }

  const tools = createAgentTools({
    config,
    store: deps.store,
    fetchImpl: deps.fetchImpl ?? fetch,
    seed,
    now: () => new Date(),
    router: boundedRouter,
    // Keep the whole page: the pack, not the fetch, decides what the model sees.
    observationLimit: Number.MAX_SAFE_INTEGER,
  })
  const fetchPage: FetchPage = deps.fetchPage ?? ((url, from) => tools.fetch(url, from))

  // 1. Candidates. Official hosts only, before any model sees the list.
  const candidates = officialCandidates(
    seed,
    deps.extraUrls ?? [],
    config.singlePass.maxCandidates,
  )
  if (candidates.length === 0) {
    return fail("blocked", "no official candidate page")
  }

  // 2. Route. One cheap call only when there is a real choice to make. A
  //    known official site with a scraper skips the route call: the scraper
  //    reads the registry pages itself, and the route runs only if the
  //    scraper cannot read the page and the model path takes over.
  const maxFetches = config.singlePass.maxFetches
  const scraper = config.scrapers ? scraperFor(seed) : null
  const runRoute = async (): Promise<string[]> => {
    const picked = candidates.slice(0, maxFetches)
    if (candidates.length <= 1) return picked
    const routeRequest = buildRouteRequest(seed, candidates, maxFetches, config)
    if (spend()) {
      const outcome = await askOnce(askDeps, routeRequest, 256)
      if (outcome.ok) {
        recordUsage(outcome.response)
        try {
          const parsed = RouteSchema.parse(parseObject(outcome.response.text))
          const allowed = new Map(candidates.map((url) => [normalizeUrl(url), url]))
          const selected: string[] = []
          for (const raw of parsed.urls) {
            const url = allowed.get(normalizeUrl(raw))
            if (url && !selected.includes(url)) selected.push(url)
            if (selected.length >= maxFetches) break
          }
          if (selected.length === 0) {
            result.warnings.push("route reply named no candidate; read the registry order")
          } else {
            return selected
          }
        } catch (err) {
          result.warnings.push(
            `route reply rejected: ${err instanceof Error ? err.message : String(err)}`,
          )
        }
      } else if (outcome.kind === "capacity") {
        // No key was leased, so nothing was spent. Read the registry order.
        result.calls -= 1
        result.warnings.push(`route skipped: ${outcome.message}`)
      } else {
        result.warnings.push(
          `route failed: ${outcome.error instanceof Error ? outcome.error.message : String(outcome.error)}`,
        )
      }
    } else {
      result.warnings.push("route skipped: provider-call ceiling reached")
    }
    return picked
  }
  const chosen = scraper ? candidates.slice(0, maxFetches) : await runRoute()

  // 3. Prefetch. At most four pages; a failed fetch is a warning.
  const prefetched = await fetchCandidates(chosen, fetchPage, seed.officialUrl, maxFetches)
  result.fetches = prefetched.pages.length
  result.warnings.push(...prefetched.warnings)
  const pages = prefetched.pages
  if (pages.length === 0) {
    return fail("blocked", "no page read")
  }
  const pageMap = new Map(pages.map((page) => [page.finalUrl, page]))

  const today = todayInPakistan(new Date())
  let draft: ProgramDraft | null = null
  let usedScraper = false
  let pack: ReturnType<typeof packPages> | null = null
  let shortlist: ReturnType<typeof buildDateShortlist> | null = null

  // 3b. Direct scraper. A known official site is read without the extraction
  //     model. Extra section pages go through the same robots-checked,
  //     provenance-tracked fetch, capped at a small fixed number.
  if (scraper) {
    let extraFetches = 0
    const maxExtraFetches = 8
    const scraperFetch = async (url: string, from: string): Promise<Observation> => {
      if (!hostAllowed(url, seed.officialHosts)) {
        throw new Error(`off-host fetch refused: ${url}`)
      }
      const key = normalizeUrl(url)
      const cached = pages.find(
        (page) => normalizeUrl(page.finalUrl) === key || normalizeUrl(page.url) === key,
      )
      if (cached) return cached
      if (extraFetches >= maxExtraFetches) {
        throw new Error("scraper extra-fetch limit reached")
      }
      extraFetches += 1
      const page = await fetchPage(url, from)
      result.fetches += 1
      const finalKey = normalizeUrl(page.finalUrl)
      const known = pages.some((existing) => normalizeUrl(existing.finalUrl) === finalKey)
      if (!known) {
        pages.push(page)
        pageMap.set(page.finalUrl, page)
      }
      return page
    }

    try {
      const scraped = await scraper.scrape({
        seed,
        pages,
        today,
        existing: deps.existing,
        warnings: result.warnings,
        fetch: scraperFetch,
      })
      if (scraped) {
        const gated = gateDraft(scraped.draft, scraped.support, pageMap)
        result.quoteDrops += gated.dropped
        if (
          gated.draft &&
          (gated.draft.title ?? "").trim() !== "" &&
          gated.draft.cycles.length > 0
        ) {
          draft = gated.draft
          result.support = gated.support
          result.notes = "Direct read of the official page."
          usedScraper = true
        } else {
          result.warnings.push(`scraper ${scraper.id} produced no usable draft`)
        }
      }
    } catch (err) {
      result.warnings.push(
        `scraper ${scraper.id} failed: ${err instanceof Error ? err.message : String(err)}`,
      )
    }

    // Fallback to the model path: route the already-fetched candidates so the
    // pack keeps the pages the route chose.
    if (!usedScraper && candidates.length > 1) {
      const routed = await runRoute()
      const picked = new Set(routed.map((url) => normalizeUrl(url)))
      const kept = pages.filter(
        (page) => picked.has(normalizeUrl(page.finalUrl)) || picked.has(normalizeUrl(page.url)),
      )
      if (kept.length > 0) {
        pages.length = 0
        pages.push(...kept)
        pageMap.clear()
        for (const page of pages) pageMap.set(page.finalUrl, page)
      }
    }
  }

  if (!draft) {
    // 4. Pack. Deadline window first, then apply, eligibility and money.
    pack = packPages(
      pages.map((page) => ({ url: page.finalUrl, text: page.text })),
      { totalChars: config.singlePass.packChars, pageChars: config.singlePass.pageChars },
    )
    result.pack = {
      chars: pack.text.length,
      pages: pack.pages.length,
      deadlineFirst: pack.deadlineFirst,
    }
    // The pack keeps windows around keywords. The shortlist reads the whole
    // page so a date the windows miss still reaches the model, verbatim.
    shortlist = buildDateShortlist(
      pages.map((page) => ({ url: page.finalUrl, text: page.text })),
    )

    // 5. Extract. One call, one schema, and at most one retry while leaving a
    //    call for verification.
    const maxExtractAttempts = Math.min(2, Math.max(1, maxCalls - 1 - result.calls))
    for (let attempt = 0; attempt < maxExtractAttempts; attempt += 1) {
      if (!spend()) break
      const extractRequest: AiRequest = {
        task: "extract",
        ...buildFinalizeRequest({
          seed,
          existingTitle: deps.existing?.title ?? null,
          notes: result.notes || "Single pass: read the official pages below.",
          evidence: pack.text,
          shortlist,
          budget: { turns: 3, fetches: maxFetches, searches: 0 },
          spent: { turns: 0, fetches: result.fetches, searches: 0 },
          budgetNote: "single pass — no more pages will be read",
          promptsDir: config.promptsDir,
        }),
        responseSchema: TURN_RESPONSE_SCHEMA,
        temperature: 0,
        maxOutputTokens: 4_096,
      }

      const outcome = await askOnce(askDeps, extractRequest, 4_096)
      if (!outcome.ok) {
        if (outcome.kind === "capacity") {
          result.calls -= 1
          return fail("budget", "no-capacity")
        }
        result.warnings.push(
          `extract failed: ${outcome.error instanceof Error ? outcome.error.message : String(outcome.error)}`,
        )
        continue
      }
      recordUsage(outcome.response)
      result.provider = outcome.response.providerId
      result.keyLabel = outcome.response.keyLabel ?? null

      try {
        const parsed = parseAgentTurn(outcome.response.text)
        result.notes = parsed.notes
        const gated = gateDraft(parsed.draft ?? null, parsed.support ?? [], pageMap)
        result.quoteDrops += gated.dropped
        result.support = gated.support
        draft = gated.draft
        // The model can emit `title: null`; a missing title is not a reason to crash.
        if (!draft || (draft.title ?? "").trim() === "" || draft.cycles.length === 0) {
          draft = null
          result.warnings.push("extract reply had no usable draft")
          continue
        }
        break
      } catch (err) {
        result.warnings.push(
          `extract reply unparsed: ${err instanceof Error ? err.message : String(err)}`,
        )
      }
    }
  }

  if (!draft) {
    return fail("failed", "empty draft")
  }

  result.sources = tools.sources()
  result.pages = pages
  result.sourceHashes = tools.hashes()
  result.warnings.push(...tools.warnings)
  result.draft = {
    ...draft,
    sources: result.sources.map((note) => ({
      url: note.url,
      title: note.title,
      lastVerified: todayInPakistan(new Date()),
    })),
  }

  // 6. Verify. The same pack and the extractor's draft; the verifier may
  //    reject fields, and its fixes already pass the normalized quote gate.
  let verification: VerifyResult
  try {
    verification = await verifyProgram({
      router: boundedRouter,
      draft: result.draft,
      support: result.support,
      sources: result.sources,
      excerpts: pages,
      researchProvider: result.provider ?? null,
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
  if (verification.turns > 0) result.turns += verification.turns

  // 7. One repair call for the rejected fields only. A repaired value enters
  //    the draft only when its quote survives the same normalized gate. A
  //    scraper draft is not repaired: the scraper has no model to ask again.
  if (
    !usedScraper &&
    !verification.ok &&
    verification.problems.length > 0 &&
    result.calls < maxCalls &&
    pack &&
    shortlist
  ) {
    const rejected = new Set(verification.problems.map((problem) => problem.field))
    const problems = verification.problems
      .map((problem) => `- ${problem.field}: ${problem.problem}`)
      .join("\n")
    const repairRequest: AiRequest = {
      task: "extract",
      ...buildFinalizeRequest({
        seed,
        existingTitle: deps.existing?.title ?? null,
        notes: result.notes,
        evidence: pack.text,
        shortlist,
        budget: { turns: 3, fetches: maxFetches, searches: 0 },
        spent: { turns: result.turns, fetches: result.fetches, searches: 0 },
        lastError: `The verifier rejected these fields:\n${problems}`,
        budgetNote: "repair turn — fix only the rejected fields",
        promptsDir: config.promptsDir,
      }),
      responseSchema: TURN_RESPONSE_SCHEMA,
      temperature: 0,
      maxOutputTokens: 4_096,
    }
    if (spend()) {
      const outcome = await askOnce(askDeps, repairRequest, 4_096)
      if (outcome.ok) {
        recordUsage(outcome.response)
        try {
          const repaired = parseAgentTurn(outcome.response.text)
          const gated = gateDraft(repaired.draft ?? null, repaired.support ?? [], pageMap)
          result.quoteDrops += gated.dropped
          const fixes: Record<string, unknown> = {}
          for (const fact of gated.support) {
            if (rejected.has(fact.field)) fixes[fact.field] = fact.value
          }
          if (Object.keys(fixes).length > 0) {
            result.draft = applyVerifierFixes(result.draft, fixes)
            result.support = [...result.support, ...gated.support.filter((fact) => rejected.has(fact.field))]
            // The quote gate is the truth check: a repaired value with a page
            // quote may publish even though the verifier flagged the old one.
            const passed = new Set(verification.passedFields)
            for (const path of Object.keys(fixes)) passed.add(path)
            verification = { ...verification, passedFields: [...passed] }
            result.warnings.push(`repair: re-quoted ${Object.keys(fixes).length} rejected field(s)`)
          }
        } catch (err) {
          result.warnings.push(
            `repair reply unparsed: ${err instanceof Error ? err.message : String(err)}`,
          )
        }
      } else if (outcome.kind === "capacity") {
        result.calls -= 1
        result.warnings.push(`repair skipped: ${outcome.message}`)
      } else {
        result.warnings.push(
          `repair failed: ${outcome.error instanceof Error ? outcome.error.message : String(outcome.error)}`,
        )
      }
    }
  }

  result.status = "finished"
  return { result, verification }
}

function buildRouteRequest(
  seed: ResearchSeed,
  candidates: string[],
  maxFetches: number,
  config: PipelineConfig,
): AiRequest {
  const template = loadPrompt("single-pass-route", config.promptsDir)
  return {
    task: "discover",
    system: "You choose official pages to read. Return JSON only.",
    user: renderPrompt(template, {
      title: seed.title,
      provider: seed.provider,
      country: seed.country ?? "Not confirmed",
      officialUrl: seed.officialUrl,
      officialHosts: seed.officialHosts.join(", "),
      candidates: candidates.map((url, index) => `${index + 1}. ${url}`).join("\n"),
      maxFetches: String(maxFetches),
    }),
    responseSchema: ROUTE_RESPONSE_SCHEMA,
    temperature: 0,
    maxOutputTokens: 256,
  }
}
