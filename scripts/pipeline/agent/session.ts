// One research session for one scholarship. The session leases a single key
// and keeps it for every turn; on failure it releases, cools the key, and
// leases the next one. It never publishes — it returns a draft and support.
import { todayInPakistan } from "../../../src/lib/cycle-status"
import { classifyFailure } from "../failure"
import { packPages, type PackResult } from "../pack"
import { NoCapacityError } from "../scheduler"
import { quoteAppearsIn } from "../text"
import type { AiRequest } from "../types"
import type { KeyLease } from "../types"
import { buildFinalizeRequest, buildResearchRequest, parseAgentTurn, TURN_RESPONSE_SCHEMA } from "./prompt"
import { createAgentTools } from "./tools"
import type {
  AgentBudget,
  Observation,
  ProgramDraft,
  ResearchResult,
  ResearchSessionDeps,
  SearchObservation,
  SourceNote,
  SupportFact,
} from "./types"

const MAX_REPAIRS = 1

function emptyResult(deps: ResearchSessionDeps): ResearchResult {
  return {
    status: "failed",
    notes: deps.checkpoint?.notes ?? "",
    sources: deps.checkpoint?.sources ?? [],
    pages: [],
    sourceHashes: {},
    draft: null,
    support: [],
    // A retry gets its own bounded budget; the report accumulates attempts.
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

// Finalize runs on the research provider, whose tightest budget is Groq at
// 8k TPM. These limits keep the input well under it while showing the windows
// that decide a fact, not the first 2,000 characters of the page. The verifier
// uses the same pack with a larger per-page limit.
const EVIDENCE_PACK_LIMIT = 8_000
const EVIDENCE_PAGE_LIMIT = 2_000

/** A deadline-first evidence pack shared with the single-pass path. */
function evidencePack(pages: Map<string, Observation>): PackResult {
  return packPages(
    [...pages.values()].map((page) => ({ url: page.finalUrl, text: page.text })),
    { totalChars: EVIDENCE_PACK_LIMIT, pageChars: EVIDENCE_PAGE_LIMIT },
  )
}

/** Keep only facts whose quote appears on the cited page. */
function supportedFacts(
  support: SupportFact[],
  pages: Map<string, Observation>,
): SupportFact[] {
  return support.filter((fact) => {
    const page = pages.get(fact.sourceUrl)
    if (!page) return false
    return quoteAppearsIn(fact.quote, page.text)
  })
}

/** Drop structured values that no surviving fact supports. */
function stripUnsupported(draft: ProgramDraft, support: SupportFact[]): ProgramDraft {
  const supported = new Set(support.map((fact) => fact.field))
  const cycles = draft.cycles.map((cycle, index) => {
    const dates = { ...cycle.dates }
    for (const field of ["opens", "deadline", "resultsDate", "studyStart"] as const) {
      if (dates[field] !== null && !supported.has(`cycles[${index}].dates.${field}`)) {
        dates[field] = null
      }
    }
    const apply = { ...cycle.apply }
    if (apply.url !== null && !supported.has(`cycles[${index}].apply.url`)) {
      apply.url = null
      apply.portalName = null
      apply.fee = null
    }
    return { ...cycle, dates, apply }
  })
  // A guide list survives only when the model supplied a support fact for it.
  // The prompt asks for one per non-empty list; this makes the rule structural
  // instead of trusting the model to remember it.
  const guide = { ...draft.guide }
  for (const key of ["steps", "documents", "tips", "timeline"] as const) {
    if (guide[key].length > 0 && !supported.has(`guide.${key}`)) guide[key] = []
  }
  return { ...draft, cycles, guide }
}

export async function runResearchSession(deps: ResearchSessionDeps): Promise<ResearchResult> {
  const result = emptyResult(deps)
  const tools = createAgentTools({
    config: deps.config,
    store: deps.store,
    fetchImpl: deps.fetchImpl,
    seed: deps.seed,
    now: () => new Date(),
    router: deps.router,
  })
  const pages = new Map<string, Observation>()
  const excludeKeys: string[] = []
  const keyFailures = new Map<string, number>()
  const today = todayInPakistan(new Date())

  const complete = deps.complete
    ? deps.complete
    : async (request: AiRequest, lease: KeyLease) => {
        const { createProvider } = await import("../providers")
        const settings = deps.config.providers[lease.providerId]
        if (!settings) throw new Error(`no settings for ${lease.providerId}`)
        const key = settings.keys?.find((entry) => entry.label === lease.label)
        const provider = createProvider(
          lease.providerId,
          { ...settings, apiKey: key?.apiKey ?? settings.apiKey },
          deps.fetchImpl,
        )
        const response = await provider.complete(
          request,
          AbortSignal.timeout(deps.config.requestTimeoutMs),
        )
        return {
          text: response.text,
          providerId: lease.providerId,
          model: lease.model,
          keyLabel: lease.label,
          usage: response.usage,
        }
      }

  let lastObservation: Observation | null = null
  let lastSearch: { query: string; hits: SearchObservation[] } | null = null
  let lastError: string | null = null
  // Once a tool budget is spent the harness asks for one forced finish turn
  // instead of breaking: a draft built from the pages already read is worth
  // more than a silent budget pause.
  let forceFinish = false

  try {
    let forcedTurn = false
    // Spend is counted in `result.calls`; `attempt` also counts retries after a
    // provider failure. Both are bounded so a bad key or a malformed reply
    // cannot buy extra requests beyond the four-call ceiling.
    const maxAttempts = deps.budget.turns + 1
    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      if (result.calls >= deps.budget.turns) {
        result.status = "budget"
        break
      }
      const outOfTools =
        result.fetches >= deps.budget.fetches && result.searches >= deps.budget.searches
      const mustFinish =
        forceFinish || outOfTools || result.calls >= deps.budget.turns - 1

      const pack = mustFinish ? evidencePack(pages) : null
      if (pack) {
        result.pack = {
          chars: pack.text.length,
          pages: pack.pages.length,
          deadlineFirst: pack.deadlineFirst,
        }
      }
      const request = pack
        ? buildFinalizeRequest({
            seed: deps.seed,
            existingTitle: deps.existing?.title ?? null,
            notes: result.notes,
            evidence: pack.text,
            budget: deps.budget,
            spent: { turns: result.turns, fetches: result.fetches, searches: result.searches },
            lastError,
            promptsDir: deps.config.promptsDir,
          })
        : buildResearchRequest({
            seed: deps.seed,
            existingTitle: deps.existing?.title ?? null,
            notes: result.notes,
            lastObservation,
            lastSearch,
            sources: tools.sources(),
            budget: deps.budget,
            spent: { turns: result.turns, fetches: result.fetches, searches: result.searches },
            mustFinish,
            lastError,
            promptsDir: deps.config.promptsDir,
          })
      const maxOutputTokens = 4_096

      let lease: KeyLease
      try {
        lease = await deps.scheduler.lease({
          task: "extract",
          estimatedInputTokens: Math.ceil((request.system.length + request.user.length) / 4),
          maxOutputTokens,
          excludeKeys,
        })
      } catch (err) {
        if (err instanceof NoCapacityError) {
          // Capacity may return later in the run: the orchestrator retries once.
          result.status = "budget"
          result.error = "no-capacity"
        } else {
          result.status = "failed"
          result.error = err instanceof Error ? err.message : String(err)
        }
        break
      }

      let response
      result.calls += 1
      try {
        response = await complete({ task: "extract", ...request, responseSchema: TURN_RESPONSE_SCHEMA, temperature: 0, maxOutputTokens }, lease)
        lease.reconcile(response.usage ?? { inputTokens: 0, outputTokens: 0 })
        lease.release({ usage: response.usage })
      } catch (err) {
        const failure = classifyFailure(err)
        const failures = (keyFailures.get(lease.label) ?? 0) + 1
        keyFailures.set(lease.label, failures)
        // Quota and auth errors always rotate the key. A transient network or
        // request error gets one retry on the same key before rotating, so a
        // single blip cannot end a session that has only one healthy key.
        const rotate =
          failure.kind === "quota" ||
          failure.kind === "auth-permanent" ||
          failure.kind === "auth-transient" ||
          failures >= 2
        if (process.env.PIPELINE_DEBUG) {
          console.error(
            `[session ${deps.seed.seedId}] turn ${result.turns + 1} key ${lease.label} failed (${failure.kind}): ${err instanceof Error ? err.message : String(err)}`,
          )
        }
        if (rotate) excludeKeys.push(lease.label)
        lease.release({ failed: true, failure })
        continue
      }

      result.provider = lease.providerId
      result.keyLabel = lease.label
      result.turns += 1
      result.inputTokens += response.usage?.inputTokens ?? 0
      result.outputTokens += response.usage?.outputTokens ?? 0
      if (response.warning) result.warnings.push(response.warning)

      let parsed
      try {
        parsed = parseAgentTurn(response.text)
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err)
        result.warnings.push(message)
        lastError = message
        if (process.env.PIPELINE_DEBUG) {
          console.error(
            `[session ${deps.seed.seedId}] turn ${result.turns + 1} unparsed: ${message}\n--- raw ---\n${response.text.slice(0, 3000)}\n---`,
          )
        }
        continue
      }
      result.notes = parsed.notes
      lastError = null
      if (process.env.PIPELINE_DEBUG) {
        console.error(
          `[session ${deps.seed.seedId}] turn ${result.turns + 1} key ${lease.label} action ${parsed.next.action}${mustFinish ? " (finalize)" : ""} tokens ${response.usage?.inputTokens ?? 0}/${response.usage?.outputTokens ?? 0}`,
        )
      }

      const action = parsed.next
      if (mustFinish && action.action !== "finish") {
        // One forced turn already happened; do not spin on the same ceiling.
        if (forcedTurn) {
          result.status = "budget"
          break
        }
        forcedTurn = true
        forceFinish = true
        continue
      }
      if (action.action === "fetch") {
        if (result.fetches >= deps.budget.fetches) {
          forceFinish = true
          result.warnings.push("fetch budget exhausted; asking the model to finish")
          continue
        }
        // A model that omits the parent is almost always fetching a link from
        // the page it just read. Default to that page, then the seed.
        const from: string = action.from ?? lastObservation?.finalUrl ?? deps.seed.officialUrl
        try {
          const observation: Observation = deps.fetchPage
            ? await deps.fetchPage(action.url, from, action.focus)
            : await tools.fetch(action.url, from, action.focus)
          lastObservation = observation
          lastSearch = null
          pages.set(observation.finalUrl, observation)
          result.fetches += 1
        } catch (err) {
          result.warnings.push(
            `fetch ${action.url} failed: ${err instanceof Error ? err.message : String(err)}`,
          )
        }
        continue
      }

      if (action.action === "search") {
        if (result.searches >= deps.budget.searches) {
          forceFinish = true
          result.warnings.push("search budget exhausted; asking the model to finish")
          continue
        }
        try {
          const hits = deps.search ? await deps.search(action.query) : await tools.search(action.query)
          result.searches += 1
          lastSearch = { query: action.query, hits }
          const fetchable = hits.filter((hit) => hit.fetchable)
          if (fetchable.length === 0) {
            result.warnings.push(`search "${action.query}" found no fetchable official page`)
          }
        } catch (err) {
          result.warnings.push(
            `search "${action.query}" failed: ${err instanceof Error ? err.message : String(err)}`,
          )
        }
        continue
      }

      // finish
      if (result.fetches === 0) {
        // A draft with no page read cannot be verified, and the prompt's
        // "never guess" rule means a seed-only draft is mostly guesses. The
        // seed URL is the one page this session exists to read, so read it
        // instead of asking the model again.
        const seedUrl = deps.seed.officialUrl
        try {
          const observation = deps.fetchPage
            ? await deps.fetchPage(seedUrl, seedUrl)
            : await tools.fetch(seedUrl, seedUrl)
          lastObservation = observation
          lastSearch = null
          pages.set(observation.finalUrl, observation)
          result.fetches += 1
          lastError = "The official page is above. Read it, then finish with the draft."
          result.warnings.push("finish rejected: fetched the official page first")
        } catch (err) {
          lastError = "You must fetch the official page before finishing. Reply with action fetch."
          result.warnings.push(
            `finish rejected: ${err instanceof Error ? err.message : String(err)}`,
          )
        }
        continue
      }
      const support = supportedFacts(parsed.support ?? [], pages)
      result.quoteDrops += (parsed.support ?? []).length - support.length
      result.support = support
      result.sources = tools.sources()
      result.pages = [...pages.values()]
      result.sourceHashes = tools.hashes()
      result.warnings.push(...tools.warnings)
      const draft = parsed.draft ? stripUnsupported(parsed.draft, support) : null
      // An unreadable image or a model that gave up must not publish a husk.
      if (!draft || draft.title.trim() === "" || draft.cycles.length === 0) {
        result.status = "failed"
        result.error = "empty draft"
        return result
      }
      const lastVerified = today
      result.draft = {
        ...draft,
        sources: result.sources.map((note) => ({
          url: note.url,
          title: note.title,
          lastVerified,
        })),
      }
      result.status = "finished"
      return result
    }

    if (result.status === "failed" && result.error === null) {
      result.status = "budget"
    }
    result.sources = tools.sources()
    result.pages = [...pages.values()]
    result.sourceHashes = tools.hashes()
    result.warnings.push(...tools.warnings)
    return result
  } catch (err) {
    result.status = "failed"
    result.error = err instanceof Error ? err.message : String(err)
    result.sources = tools.sources()
    result.pages = [...pages.values()]
    result.sourceHashes = tools.hashes()
    result.warnings.push(...tools.warnings)
    return result
  }
}

export type { AgentBudget, SourceNote }