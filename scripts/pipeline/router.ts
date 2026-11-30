// Quota-aware router. It walks the configured order for a task, skips
// excluded, cooling, or over-cap providers, records every successful call, and
// cools a provider down after a quota or auth failure. A paused run is the
// normal outcome when every provider is exhausted, not a crash.
import { todayInPakistan } from "../../src/lib/cycle-status"
import { classifyFailure } from "./failure"
import type { FetchLike } from "./http"
import { createProvider } from "./providers"
import {
  applyKeyFailure,
  callsOn,
  coolKeyGroup,
  keyReady,
  recordProviderCall,
  recordProviderTokens,
  setProviderCooldown,
  syncKeyFingerprints,
  type StateStore,
} from "./state"
import type {
  AiRequest,
  AiResponse,
  PipelineConfig,
  Provider,
  ProviderId,
  ProviderResult,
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
  fetchImpl?: FetchLike
  now?: () => Date
  sleep?: (ms: number) => Promise<void>
}

const INLINE_RETRY_MAX_MS = 30_000
const INLINE_RETRY_ATTEMPTS = 2

function failureMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}
interface ProviderKeyInstance {
  label: string
  provider: Provider
}

export function createRouter(deps: RouterDeps): Router {
  const {
    config,
    store,
    fetchImpl,
    now = () => new Date(),
    sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
  } = deps

  const keyPools: Partial<Record<ProviderId, ProviderKeyInstance[]>> = {}
  const rotationIndex: Partial<Record<ProviderId, number>> = {}

  // Record key identities once per router so a rotated secret starts healthy.
  // A dry run uses a memory store, so this never touches the real state file.
  const current = store.get()
  const synced = syncKeyFingerprints(current, config.providers)
  if (synced !== current) store.set(synced)

  for (const id of Object.keys(config.providers) as ProviderId[]) {
    const settings = config.providers[id]
    if (!settings) continue

    const keys =
      settings.keys && settings.keys.length > 0
        ? settings.keys
        : [{ label: `${id}:1`, apiKey: settings.apiKey }]

    keyPools[id] = keys.map((key) => ({
      label: key.label,
      provider: createProvider(id, { ...settings, apiKey: key.apiKey }, fetchImpl),
    }))
    rotationIndex[id] = 0
  }

  let timeShift = 0
  function currentTime(): Date {
    return new Date(now().getTime() + timeShift)
  }

  function ready(id: ProviderId, date: Date): boolean {
    const pool = keyPools[id]
    if (!pool || pool.length === 0) return false
    const state = store.get()
    const hasReadyKey = pool.some((k) => keyReady(state, id, k.label, date, pool.length > 1))
    if (!hasReadyKey) return false
    return callsOn(state, todayInPakistan(date)) < config.dailyCallLimit
  }

  return {
    available(task, exclude = []) {
      const date = currentTime()
      return config.routing[task].filter((id) => !exclude.includes(id) && ready(id, date))
    },

    async complete(request: AiRequest, options = {}): Promise<AiResponse> {
      const exclude = options.exclude ?? []
      let lastError: Error | null = null

      for (const id of config.routing[request.task]) {
        if (exclude.includes(id)) continue
        const pool = keyPools[id]
        if (!pool || pool.length === 0) continue

        const callDay = todayInPakistan(currentTime())
        if (callsOn(store.get(), callDay) >= config.dailyCallLimit) continue

        let inlineRetries = 0

        for (;;) {
          const date = currentTime()
          const start = rotationIndex[id] ?? 0
          let earliestCooldownMs: number | null = null

          // Single-key provider: inline retry without permanent cooldown
          if (pool.length === 1) {
            const keyInst = pool[0]!
            const state = store.get()
            if (!keyReady(state, id, keyInst.label, date)) {
              break
            }

            let singleKeyRetries = 0
            let succeeded = false
            let singleKeyResult: ProviderResult = { text: "" }

            while (!succeeded) {
              try {
                singleKeyResult = await keyInst.provider.complete(
                  request,
                  AbortSignal.timeout(config.requestTimeoutMs),
                )
                succeeded = true
              } catch (err) {
                lastError = err instanceof Error ? err : new Error(String(err))
                const failure = classifyFailure(err)
                const until =
                  failure.cooldownMs === null
                    ? null
                    : new Date(date.getTime() + failure.cooldownMs).toISOString()

                if (
                  failure.retryAfterMs !== null &&
                  failure.retryAfterMs <= INLINE_RETRY_MAX_MS &&
                  singleKeyRetries < INLINE_RETRY_ATTEMPTS
                ) {
                  singleKeyRetries += 1
                  await sleep(failure.retryAfterMs + 250)
                  timeShift += failure.retryAfterMs + 250
                  continue
                }

                store.set(
                  applyKeyFailure(store.get(), id, keyInst.label, failure, date, failureMessage(err)),
                )
                // A single key is the whole provider, so its failure still
                // pauses the provider. A pool never promotes one key.
                if (until !== null) {
                  store.set(setProviderCooldown(store.get(), id, until, failureMessage(err)))
                }
                if (failure.kind === "quota" && failure.orgId !== null && until !== null) {
                  store.set(
                    coolKeyGroup(store.get(), id, failure.orgId, until, failureMessage(err)),
                  )
                }
                break
              }
            }

            if (succeeded) {
              const callDay = todayInPakistan(currentTime())
              let next = recordProviderCall(store.get(), id, callDay, keyInst.label)
              if (singleKeyResult.usage) {
                next = recordProviderTokens(next, id, callDay, keyInst.label, singleKeyResult.usage)
              }
              store.set(next)
              return {
                text: singleKeyResult.text,
                providerId: id,
                model: keyInst.provider.model,
                keyLabel: keyInst.label,
                usage: singleKeyResult.usage,
              }
            }
            break
          }

          // Multi-key pool rotation loop
          for (let step = 0; step < pool.length; step++) {
            const idx = (start + step) % pool.length
            const keyInst = pool[idx]!
            const state = store.get()

            if (!keyReady(state, id, keyInst.label, date, true)) {
              const until = state.providers[id]?.keys?.[keyInst.label]?.cooldownUntil
              if (until) {
                const untilMs = Date.parse(until)
                if (!Number.isNaN(untilMs) && untilMs > date.getTime()) {
                  const remaining = untilMs - date.getTime()
                  if (earliestCooldownMs === null || remaining < earliestCooldownMs) {
                    earliestCooldownMs = remaining
                  }
                }
              }
              continue
            }

            try {
              const result = await keyInst.provider.complete(
                request,
                AbortSignal.timeout(config.requestTimeoutMs),
              )

              rotationIndex[id] = (idx + 1) % pool.length

              const callDay = todayInPakistan(date)
              let next = recordProviderCall(store.get(), id, callDay, keyInst.label)
              if (result.usage) {
                next = recordProviderTokens(next, id, callDay, keyInst.label, result.usage)
              }
              store.set(next)
              return {
                text: result.text,
                providerId: id,
                model: keyInst.provider.model,
                keyLabel: keyInst.label,
                usage: result.usage,
              }
            } catch (err) {
              lastError = err instanceof Error ? err : new Error(String(err))
              const failure = classifyFailure(err)
              const until =
                failure.cooldownMs === null
                  ? null
                  : new Date(date.getTime() + failure.cooldownMs).toISOString()

              // The failing key records its own cooldown and any organization
              // id first, so group cooling includes it.
              store.set(
                applyKeyFailure(store.get(), id, keyInst.label, failure, date, failureMessage(err)),
              )
              if (failure.kind === "quota" && failure.orgId !== null && until !== null) {
                store.set(coolKeyGroup(store.get(), id, failure.orgId, until, failureMessage(err)))
              }
              if (
                failure.cooldownMs !== null &&
                (earliestCooldownMs === null || failure.cooldownMs < earliestCooldownMs)
              ) {
                earliestCooldownMs = failure.cooldownMs
              }
              continue
            }
          }

          if (
            earliestCooldownMs !== null &&
            earliestCooldownMs <= INLINE_RETRY_MAX_MS &&
            inlineRetries < INLINE_RETRY_ATTEMPTS
          ) {
            inlineRetries += 1
            await sleep(earliestCooldownMs + 250)
            timeShift += earliestCooldownMs + 250
            continue
          }

          // Never promote one key's cooldown to the whole provider: a bad key
          // cooled for 24h would otherwise lock out every healthy key in the pool.
          break
        }
      }

      throw new ProvidersExhaustedError(lastError?.message ?? "No AI provider is available")
    },
  }
}
