// One provider request with one leased key, counted as one request. The caller
// owns the budget and decides whether to retry: `askOnce` never loops on its
// own, so a four-call ceiling can never be exceeded by retries hiding inside a
// router helper.
import { classifyFailure } from "./failure"
import { NoCapacityError, type RateLimitScheduler } from "./scheduler"
import type { FetchLike } from "./http"
import type { AiRequest, AiResponse, KeyLease, PipelineConfig } from "./types"

export type CompleteWithLease = (request: AiRequest, lease: KeyLease) => Promise<AiResponse>

/** Build the provider call a leased key should run; tests inject their own. */
export function leaseCompleter(config: PipelineConfig, fetchImpl?: FetchLike): CompleteWithLease {
  return async (request: AiRequest, lease: KeyLease) => {
    const { createProvider } = await import("./providers")
    const settings = config.providers[lease.providerId]
    if (!settings) throw new Error(`no settings for ${lease.providerId}`)
    const key = settings.keys?.find((entry) => entry.label === lease.label)
    const provider = createProvider(
      lease.providerId,
      { ...settings, apiKey: key?.apiKey ?? settings.apiKey },
      fetchImpl,
    )
    const response = await provider.complete(
      request,
      AbortSignal.timeout(config.requestTimeoutMs),
    )
    return {
      text: response.text,
      providerId: lease.providerId,
      model: lease.model,
      keyLabel: lease.label,
      usage: response.usage,
      warning: response.warning,
    }
  }
}

export interface AskDeps {
  config: PipelineConfig
  scheduler: RateLimitScheduler
  fetchImpl?: FetchLike
  seedId: string
  /** Test hook; defaults to a real provider call on the leased key. */
  complete?: CompleteWithLease
  /** Keys that already failed badly enough to skip for the rest of the seed. */
  excludeKeys: string[]
  keyFailures: Map<string, number>
}

export type AskOutcome =
  | { ok: true; response: AiResponse; lease: KeyLease }
  | { ok: false; kind: "capacity"; message: string }
  | { ok: false; kind: "failed"; error: unknown; lease: KeyLease }

/**
 * One lease, one provider request. A `capacity` outcome made no request and
 * must not be counted; a `failed` outcome made one and must be counted.
 */
export async function askOnce(
  deps: AskDeps,
  request: AiRequest,
  maxOutputTokens: number,
): Promise<AskOutcome> {
  let lease: KeyLease
  try {
    lease = await deps.scheduler.lease({
      task: request.task,
      estimatedInputTokens: Math.ceil((request.system.length + request.user.length) / 4),
      maxOutputTokens,
      excludeKeys: deps.excludeKeys,
    })
  } catch (err) {
    if (err instanceof NoCapacityError) {
      return { ok: false, kind: "capacity", message: err.message }
    }
    return {
      ok: false,
      kind: "capacity",
      message: err instanceof Error ? err.message : String(err),
    }
  }

  const complete = deps.complete ?? leaseCompleter(deps.config, deps.fetchImpl)
  try {
    const response = await complete(request, lease)
    lease.reconcile(response.usage ?? { inputTokens: 0, outputTokens: 0 })
    lease.release({ usage: response.usage })
    return { ok: true, response, lease }
  } catch (err) {
    const failure = classifyFailure(err)
    const failures = (deps.keyFailures.get(lease.label) ?? 0) + 1
    deps.keyFailures.set(lease.label, failures)
    // Quota and auth errors always rotate the key. A transient network or
    // request error gets one retry on the same key before rotating, so a
    // single blip cannot end a seed that has only one healthy key.
    const rotate =
      failure.kind === "quota" ||
      failure.kind === "auth-permanent" ||
      failure.kind === "auth-transient" ||
      failures >= 2
    if (rotate) deps.excludeKeys.push(lease.label)
    lease.release({ failed: true, failure })
    return { ok: false, kind: "failed", error: err, lease }
  }
}
