// Quota-aware router. Every call leases one key through the rate-limit
// scheduler, which owns capacity, cooldowns, and token accounting. A paused
// run is the normal outcome when every provider is exhausted, not a crash.
import { todayInPakistan } from "../../src/lib/cycle-status"
import { classifyFailure } from "./failure"
import type { FetchLike } from "./http"
import { createProvider } from "./providers"
import { RequestTooLargeError, type RateLimitScheduler } from "./scheduler"
import { syncKeyFingerprints, callsOn, type StateStore } from "./state"
import type {
  AiRequest,
  AiResponse,
  PipelineConfig,
  ProviderId,
  Router,
} from "./types"

export class ProvidersExhaustedError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "ProvidersExhaustedError"
  }
}

export interface RouterDeps {
  config: PipelineConfig
  store: StateStore
  scheduler: RateLimitScheduler
  fetchImpl?: FetchLike
}

function failureMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}

export function createRouter(deps: RouterDeps): Router {
  const { config, store, scheduler, fetchImpl } = deps

  // Record key identities once per router so a rotated secret starts healthy.
  // A dry run uses a memory store, so this never touches the real state file.
  const current = store.get()
  const synced = syncKeyFingerprints(current, config.providers)
  if (synced !== current) store.set(synced)

  return {
    available(task, exclude = []) {
      const state = store.get()
      if (callsOn(state, todayInPakistan(new Date())) >= config.dailyCallLimit) return []
      return scheduler.available({ task, excludeProviders: exclude })
    },

    async complete(request: AiRequest, options = {}): Promise<AiResponse> {
      const excludeProviders = [...(options.exclude ?? [])]
      const excludeKeys: string[] = []
      let lastError: Error | null = null

      for (let attempt = 0; attempt < config.maxAttempts; attempt += 1) {
        let lease
        try {
          lease = await scheduler.lease({
            task: request.task,
            estimatedInputTokens: Math.ceil(
              (request.system.length + request.user.length) / 4,
            ),
            maxOutputTokens: request.maxOutputTokens,
            excludeProviders,
            excludeKeys,
          })
        } catch (err) {
          // A request bigger than one provider's TPM window is not a dead end:
          // skip that provider and let the next one in the routing order try.
          if (err instanceof RequestTooLargeError) {
            if (!excludeProviders.includes(err.providerId)) {
              excludeProviders.push(err.providerId)
            }
            lastError = err
            continue
          }
          throw new ProvidersExhaustedError(failureMessage(err))
        }

        const settings = config.providers[lease.providerId]
        if (!settings) {
          lease.release({ failed: true, failure: classifyFailure(new Error("no settings")) })
          excludeKeys.push(lease.label)
          continue
        }

        const provider = createProvider(
          lease.providerId,
          { ...settings, apiKey: keyFor(settings, lease.label) },
          fetchImpl,
        )

        try {
          const result = await provider.complete(
            request,
            AbortSignal.timeout(config.requestTimeoutMs),
          )
          lease.reconcile(result.usage ?? { inputTokens: 0, outputTokens: 0 })
          lease.release({ usage: result.usage })
          return {
            text: result.text,
            providerId: lease.providerId,
            model: lease.model,
            keyLabel: lease.label,
            usage: result.usage,
            warning: result.warning,
          }
        } catch (err) {
          lastError = err instanceof Error ? err : new Error(String(err))
          lease.release({ failed: true, failure: classifyFailure(err) })
          excludeKeys.push(lease.label)
        }
      }

      throw new ProvidersExhaustedError(
        lastError?.message ?? "No AI provider is available",
      )
    },
  }
}

/** Resolve the API key for a lease label from the provider's key pool. */
function keyFor(
  settings: NonNullable<PipelineConfig["providers"][ProviderId]>,
  label: string,
): string {
  const match = settings.keys?.find((key) => key.label === label)
  return match?.apiKey ?? settings.apiKey
}