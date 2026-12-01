// Rate-limit scheduler. Each session leases one key exclusively and keeps it
// for the whole scholarship. Leases are granted against sliding 60s windows
// per group and persisted day totals per key; when no key has capacity the
// scheduler sleeps until the earliest window opens instead of overshooting.
import { todayInPakistan } from "../../src/lib/cycle-status"
import { classifyFailure, type FailureClassification } from "./failure"
import { defaultLimits } from "./limits"
import {
  applyKeyFailure,
  callsOn,
  coolKeyGroup,
  keyReady,
  recordProviderCall,
  recordProviderTokens,
  setKeyCooldown,
  type StateStore,
} from "./state"
import type {
  AiTask,
  KeyLease,
  LeaseRequest,
  ModelLimits,
  PipelineConfig,
  ProviderId,
  TokenUsage,
} from "./types"

export class RequestTooLargeError extends Error {
  readonly providerId: ProviderId

  constructor(providerId: ProviderId, message: string) {
    super(message)
    this.name = "RequestTooLargeError"
    this.providerId = providerId
  }
}

export class NoCapacityError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "NoCapacityError"
  }
}

interface KeyInstance {
  providerId: ProviderId
  label: string
  model: string
  group: string
}

interface Window {
  requests: number
  tokens: number
  /** Epoch ms of the oldest request in the window. */
  oldestAt: number
}

const WINDOW_MS = 60_000
const DAY_MS = 24 * 60 * 60_000
/** How long to wait when every usable key is held by another session. */
const LEASE_POLL_MS = 250

function groupFor(providerId: ProviderId, label: string, state: ReturnType<StateStore["get"]>): string {
  if (providerId === "groq") {
    const orgId = state.providers.groq?.keys?.[label]?.orgId
    // A key with no known org still gets its own window: pooling several
    // accounts must not make them share one account's TPM.
    return orgId ? `groq:${orgId}` : `groq:${label}`
  }
  if (providerId === "gemini") {
    const project = state.providers.gemini?.keys?.[label]?.orgId
    return project ? `gemini:${project}` : `gemini:${label}`
  }
  return providerId
}

export interface SchedulerDeps {
  config: PipelineConfig
  store: StateStore
  now?: () => Date
  sleep?: (ms: number) => Promise<void>
}

export class RateLimitScheduler {
  private readonly config: PipelineConfig
  private readonly store: StateStore
  private readonly now: () => Date
  private readonly sleep: (ms: number) => Promise<void>
  private readonly keys: KeyInstance[] = []
  private readonly leased = new Set<string>()
  /** key label -> epoch ms of its last lease, for least-recently-used rotation */
  private readonly lastLeasedAt = new Map<string, number>()
  /** group -> sliding 60s window */
  private readonly windows = new Map<string, Window>()

  constructor(deps: SchedulerDeps) {
    this.config = deps.config
    this.store = deps.store
    this.now = deps.now ?? (() => new Date())
    this.sleep = deps.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)))

    for (const id of Object.keys(this.config.providers) as ProviderId[]) {
      const settings = this.config.providers[id]
      if (!settings) continue
      const pool =
        settings.keys && settings.keys.length > 0
          ? settings.keys
          : [{ label: `${id}:1`, apiKey: settings.apiKey }]
      for (const key of pool) {
        this.keys.push({
          providerId: id,
          label: key.label,
          model: settings.model,
          group: groupFor(id, key.label, this.store.get()),
        })
      }
    }
  }

  private limitsFor(key: KeyInstance): ModelLimits {
    const override = this.config.limits?.[key.providerId]?.limits
    return override ?? defaultLimits(key.providerId, key.model).limits
  }

  private windowFor(group: string, at: number): Window {
    let window = this.windows.get(group)
    if (!window) {
      window = { requests: 0, tokens: 0, oldestAt: at }
      this.windows.set(group, window)
    }
    if (at - window.oldestAt >= WINDOW_MS) {
      window.requests = 0
      window.tokens = 0
      window.oldestAt = at
    }
    return window
  }

  /** The provider ids with at least one leaseable key for the task. */
  available(request: {
    task: AiTask
    excludeProviders?: ProviderId[]
    excludeKeys?: string[]
  }): ProviderId[] {
    const date = this.now()
    const state = this.store.get()
    const seen = new Set<ProviderId>()
    for (const key of this.keys) {
      if (request.excludeProviders?.includes(key.providerId)) continue
      if (request.excludeKeys?.includes(key.label)) continue
      if (this.leased.has(key.label)) continue
      if (!keyReady(state, key.providerId, key.label, date, true)) continue
      if (callsOn(state, todayInPakistan(date)) >= this.config.dailyCallLimit) continue
      seen.add(key.providerId)
    }
    return this.config.routing[request.task].filter(
      (id) => seen.has(id) && !request.excludeProviders?.includes(id),
    )
  }

  /**
   * Lease one key exclusively. Tries providers in routing order, sleeps until
   * the earliest window opens when every key is at capacity, and throws
   * NoCapacityError when nothing can serve within the wait budget.
   */
  async lease(request: LeaseRequest): Promise<KeyLease> {
    const order = request.providerId
      ? [request.providerId]
      : this.config.routing[request.task]
    const deadline = this.now().getTime() + this.config.leaseWaitMs

    for (;;) {
      const at = this.now()
      const state = this.store.get()
      const day = todayInPakistan(at)
      let earliestWait: number | null = null
      // A key held by another session is not exhausted: it frees when that
      // call returns. With a small pool and several workers, treating it as
      // no-capacity pauses sessions that only needed to wait a moment.
      let waitingOnLease = false

      for (const id of order) {
        if (request.excludeProviders?.includes(id)) continue
        // With several keys on one provider, spread the load: every call
        // takes the least recently used key, so parallel sessions do not all
        // queue behind the first key in the pool.
        let best: KeyInstance | null = null
        let bestAt = Number.POSITIVE_INFINITY
        for (const key of this.keys) {
          if (key.providerId !== id) continue
          if (request.excludeKeys?.includes(key.label)) continue
          if (!keyReady(state, key.providerId, key.label, at, true)) continue
          if (callsOn(state, day) >= this.config.dailyCallLimit) continue

          const limits = this.limitsFor(key)
          const estimate = request.estimatedInputTokens + request.maxOutputTokens
          if (limits.tpm > 0 && estimate > limits.tpm) {
            throw new RequestTooLargeError(
              key.providerId,
              `${key.label}: ${estimate} tokens exceeds the ${limits.tpm} TPM group limit`,
            )
          }

          // Checked after the hard limits so a too-large request fails fast
          // even while its key is busy, but a merely busy key makes us poll.
          if (this.leased.has(key.label)) {
            waitingOnLease = true
            continue
          }

          const window = this.windowFor(key.group, at.getTime())
          // Daily limits are per key when the pool has several accounts; a
          // single-key provider falls back to the provider totals for state
          // written before per-key accounting existed.
          const poolSize = this.keys.filter((entry) => entry.providerId === key.providerId).length
          const keyUsage = state.providers[key.providerId]?.keys?.[key.label]
          const dayTokens =
            keyUsage?.tokensByDay?.[day] ??
            (poolSize === 1 ? (state.providers[key.providerId]?.tokensByDay?.[day] ?? 0) : 0)
          const dayCalls =
            keyUsage?.callsByDay?.[day] ??
            (poolSize === 1 ? (state.providers[key.providerId]?.callsByDay?.[day] ?? 0) : 0)

          const waits: number[] = []
          if (limits.rpm > 0 && window.requests >= limits.rpm) {
            waits.push(WINDOW_MS - (at.getTime() - window.oldestAt))
          }
          if (limits.tpm > 0 && window.tokens + estimate > limits.tpm) {
            waits.push(WINDOW_MS - (at.getTime() - window.oldestAt))
          }
          if (limits.rpd > 0 && dayCalls >= limits.rpd) {
            waits.push(DAY_MS)
          }
          if (limits.tpd > 0 && dayTokens + estimate > limits.tpd) {
            waits.push(DAY_MS)
          }

          if (waits.length > 0) {
            const wait = Math.max(0, ...waits)
            if (earliestWait === null || wait < earliestWait) earliestWait = wait
            continue
          }

          const lastAt = this.lastLeasedAt.get(key.label) ?? 0
          if (best === null || lastAt < bestAt) {
            best = key
            bestAt = lastAt
          }
        }
        if (best !== null) return this.makeLease(best, request)
      }

      if (waitingOnLease) {
        earliestWait =
          earliestWait === null ? LEASE_POLL_MS : Math.min(earliestWait, LEASE_POLL_MS)
      }

      if (earliestWait !== null && this.now().getTime() + earliestWait <= deadline) {
        await this.sleep(earliestWait + 50)
        continue
      }
      throw new NoCapacityError(
        request.providerId
          ? `No capacity for ${request.providerId}`
          : `No capacity for ${request.task}`,
      )
    }
  }

  private makeLease(key: KeyInstance, request: LeaseRequest): KeyLease {
    this.leased.add(key.label)
    this.lastLeasedAt.set(key.label, this.now().getTime())
    const estimate = request.estimatedInputTokens + request.maxOutputTokens
    let reserved = estimate
    const window = this.windowFor(key.group, this.now().getTime())
    window.requests += 1
    window.tokens += estimate

    const scheduler = this
    return {
      providerId: key.providerId,
      label: key.label,
      model: key.model,
      group: key.group,
      reserve(tokens: number): boolean {
        if (tokens < 0) return false
        reserved += tokens
        window.tokens += tokens
        return true
      },
      reconcile(usage: TokenUsage): void {
        const actual = usage.inputTokens + usage.outputTokens
        reserved += actual - estimate
        window.tokens += actual - estimate
      },
      release(result?: {
        failed?: boolean
        failure?: FailureClassification
        usage?: TokenUsage
      }): void {
        scheduler.leased.delete(key.label)
        if (result?.usage) {
          const actual = result.usage.inputTokens + result.usage.outputTokens
          window.tokens += actual - reserved
        }
        const date = scheduler.now()
        const day = todayInPakistan(date)
        let next = recordProviderCall(scheduler.store.get(), key.providerId, day, key.label)
        if (result?.usage) {
          next = recordProviderTokens(next, key.providerId, day, key.label, result.usage)
        }
        scheduler.store.set(next)

        if (result?.failed) {
          const failure = result.failure ?? classifyFailure(new Error("lease failed"))
          const until =
            failure.cooldownMs === null
              ? null
              : new Date(date.getTime() + failure.cooldownMs).toISOString()
          scheduler.store.set(
            applyKeyFailure(scheduler.store.get(), key.providerId, key.label, failure, date, "lease failed"),
          )
          if (failure.kind === "quota" && failure.orgId !== null && until !== null) {
            scheduler.store.set(
              coolKeyGroup(scheduler.store.get(), key.providerId, failure.orgId, until, "lease failed"),
            )
          }
        }
      },
    }
  }

  /** A read-only view of the current windows for diagnostics. */
  snapshot(): Array<{
    group: string
    requests: number
    tokens: number
    dayRequests: number
    dayTokens: number
  }> {
    const at = this.now()
    const day = todayInPakistan(at)
    const state = this.store.get()
    return [...this.windows.entries()].map(([group, window]) => {
      const key = this.keys.find((entry) => entry.group === group)
      return {
        group,
        requests: window.requests,
        tokens: window.tokens,
        dayRequests: key ? state.providers[key.providerId]?.callsByDay?.[day] ?? 0 : 0,
        dayTokens: key ? state.providers[key.providerId]?.tokensByDay?.[day] ?? 0 : 0,
      }
    })
  }
}