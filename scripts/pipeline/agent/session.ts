// One research session for one scholarship. The session leases a single key
// and keeps it for every turn; on failure it releases, cools the key, and
// leases the next one. It never publishes — it returns a draft and support.
import { todayInPakistan } from "../../../src/lib/cycle-status"
import { NoCapacityError } from "../scheduler"
import type { AiRequest } from "../types"
import type { KeyLease } from "../types"
import { buildResearchRequest, parseAgentTurn } from "./prompt"
import { createAgentTools } from "./tools"
import type {
  AgentBudget,
  Observation,
  ProgramDraft,
  ResearchResult,
  ResearchSessionDeps,
  SourceNote,
  SupportFact,
} from "./types"

const MAX_REPAIRS = 1

function emptyResult(deps: ResearchSessionDeps): ResearchResult {
  return {
    status: "failed",
    notes: deps.checkpoint?.notes ?? "",
    sources: deps.checkpoint?.sources ?? [],
    sourceHashes: {},
    draft: null,
    support: [],
    sectionSources: {},
    // A retry gets its own bounded budget; the report accumulates attempts.
    turns: 0,
    fetches: 0,
    searches: 0,
    inputTokens: 0,
    outputTokens: 0,
    warnings: [],
    error: null,
    provider: null,
    keyLabel: null,
  }
}

/** Keep only facts whose quote appears on the cited page. */
function supportedFacts(
  support: SupportFact[],
  pages: Map<string, Observation>,
): SupportFact[] {
  return support.filter((fact) => {
    const page = pages.get(fact.sourceUrl)
    if (!page) return false
    return page.text.includes(fact.quote)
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
  return { ...draft, cycles }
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

  try {
    for (let turn = 0; turn < deps.budget.turns; turn += 1) {
      if (result.fetches >= deps.budget.fetches && result.searches >= deps.budget.searches) {
        result.status = "budget"
        break
      }

      const request = buildResearchRequest({
        seed: deps.seed,
        existingTitle: deps.existing?.title ?? null,
        notes: result.notes,
        lastObservation,
        sources: tools.sources(),
        budget: deps.budget,
        spent: { turns: result.turns, fetches: result.fetches, searches: result.searches },
        promptsDir: deps.config.promptsDir,
      })

      let lease: KeyLease
      try {
        lease = await deps.scheduler.lease({
          task: "extract",
          estimatedInputTokens: Math.ceil((request.system.length + request.user.length) / 4),
          maxOutputTokens: 4096,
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
      try {
        response = await complete({ task: "extract", ...request, temperature: 0, maxOutputTokens: 4096 }, lease)
        lease.reconcile(response.usage ?? { inputTokens: 0, outputTokens: 0 })
        lease.release({ usage: response.usage })
      } catch (err) {
        lease.release({ failed: true })
        excludeKeys.push(lease.label)
        turn -= 1 // retry this turn on the next key without spending budget
        continue
      }

      result.provider = lease.providerId
      result.keyLabel = lease.label
      result.turns += 1
      result.inputTokens += response.usage?.inputTokens ?? 0
      result.outputTokens += response.usage?.outputTokens ?? 0

      let parsed
      try {
        parsed = parseAgentTurn(response.text)
      } catch (err) {
        result.warnings.push(err instanceof Error ? err.message : String(err))
        continue
      }
      result.notes = parsed.notes

      const action = parsed.next
      if (action.action === "fetch") {
        if (result.fetches >= deps.budget.fetches) {
          result.status = "budget"
          break
        }
        try {
          const observation = deps.fetchPage
            ? await deps.fetchPage(action.url, action.from, action.focus)
            : await tools.fetch(action.url, action.from, action.focus)
          lastObservation = observation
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
          result.status = "budget"
          break
        }
        try {
          const hits = deps.search ? await deps.search(action.query) : await tools.search(action.query)
          result.searches += 1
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
      const support = supportedFacts(parsed.support ?? [], pages)
      result.support = support
      result.sectionSources = parsed.sectionSources ?? {}
      result.sources = tools.sources()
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
    result.sourceHashes = tools.hashes()
    result.warnings.push(...tools.warnings)
    return result
  } catch (err) {
    result.status = "failed"
    result.error = err instanceof Error ? err.message : String(err)
    result.sources = tools.sources()
    result.sourceHashes = tools.hashes()
    result.warnings.push(...tools.warnings)
    return result
  }
}

export type { AgentBudget, SourceNote }