// Checkpoint state for the daily run. Committed to the repository so a run
// that pauses on quota exhaustion resumes exactly where it stopped.
//
// Every update is immutable: callers get a new state object, which makes the
// orchestrator's "persist once per item" rule easy to reason about.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import path from "node:path"
import { z } from "zod"
import type {
  DiscoveryState,
  ItemCheckpoint,
  KeyFailureKind,
  KeyUsage,
  PipelineState,
  ProviderId,
  ProviderSettings,
  ProviderUsage,
  SearchProviderId,
  SearchProviderUsage,
  SearchResult,
  SearchState,
  SessionCheckpoint,
  TokenUsage,
} from "./types"
import { keyFingerprint } from "./key-pool"
import type { FailureClassification } from "./failure"

export class StateError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "StateError"
  }
}

const ItemCheckpointSchema = z
  .object({
    state: z.enum([
      "pending",
      "fetched",
      "extracted",
      "verified",
      "published",
      "failed",
      "dead",
    ]),
    attempts: z.number().int().min(0),
    hash: z.string().nullable(),
    lastError: z.string().nullable(),
    updatedAt: z.string(),
  })
  .strict()

const RunCheckpointSchema = z
  .object({
    runId: z.string().min(1),
    startedAt: z.string(),
    status: z.enum(["running", "paused", "complete", "failed"]),
    items: z.record(z.string(), ItemCheckpointSchema),
  })
  .strict()

const PageHealthSchema = z
  .object({
    hash: z.string(),
    textLength: z.number().int().min(0),
    lastFetchedAt: z.string(),
    failures: z.number().int().min(0),
  })
  .strict()

const SourceHealthSchema = z
  .object({
    lastFetchedAt: z.string().nullable(),
    failures: z.number().int().min(0),
    retired: z.boolean(),
    nextEligibleAt: z.string().nullable(),
  })
  .strict()

const KeyUsageSchema = z
  .object({
    callsByDay: z.record(z.string(), z.number().int().min(0)),
    // Optional so state written before token accounting still loads.
    tokensByDay: z.record(z.string(), z.number().int().min(0)).optional(),
    cooldownUntil: z.string().nullable(),
    lastError: z.string().nullable(),
    // Optional so state written before key health tracking still loads.
    fingerprint: z.string().nullable().optional(),
    orgId: z.string().nullable().optional(),
    disabledAt: z.string().nullable().optional(),
    lastFailureKind: z
      .enum(["quota", "auth-transient", "auth-permanent", "request", "network"])
      .nullable()
      .optional(),
  })
  .strict()

const ProviderUsageSchema = z
  .object({
    callsByDay: z.record(z.string(), z.number().int().min(0)),
    tokensByDay: z.record(z.string(), z.number().int().min(0)).optional(),
    cooldownUntil: z.string().nullable(),
    lastError: z.string().nullable(),
    keys: z.record(z.string(), KeyUsageSchema).optional(),
  })
  .strict()

const DiscoveryQuerySchema = z
  .object({
    id: z.string().min(1),
    text: z.string().min(1),
    round: z.number().int().min(1),
    origin: z.enum(["seed", "gap"]),
    createdAt: z.string(),
  })
  .strict()

const DiscoverySeenUrlSchema = z
  .object({
    firstSeenAt: z.string(),
    status: z.number().int().nullable(),
    contentHash: z.string().optional(),
  })
  .strict()

const DiscoveryHostHealthSchema = z
  .object({
    lastFetchedAt: z.string().nullable(),
    failures: z.number().int().min(0),
    nextEligibleAt: z.string().nullable(),
  })
  .strict()

const DiscoveryStateSchema = z
  .object({
    seenUrls: z.record(z.string(), DiscoverySeenUrlSchema),
    queries: z.array(DiscoveryQuerySchema),
    hostHealth: z.record(z.string(), DiscoveryHostHealthSchema),
    lastSearchAt: z.string().nullable().optional(),
    lastSearchAttemptAt: z.string().nullable().optional(),
  })
  .strict()

const SearchKeyUsageSchema = z
  .object({
    callsByMonth: z.record(z.string(), z.number().int().min(0)),
    cooldownUntil: z.string().nullable(),
    lastError: z.string().nullable(),
  })
  .strict()

const SearchProviderUsageSchema = z
  .object({
    callsByMonth: z.record(z.string(), z.number().int().min(0)),
    keys: z.record(z.string(), SearchKeyUsageSchema),
  })
  .strict()

const SearchCacheEntrySchema = z
  .object({
    at: z.string(),
    results: z.array(
      z
        .object({
          url: z.string(),
          title: z.string(),
          snippet: z.string(),
          provider: z.enum(["brave", "exa", "tavily"]),
        })
        .strict(),
    ),
  })
  .strict()

const SearchStateSchema = z
  .object({
    usage: z.record(z.string(), SearchProviderUsageSchema),
    cache: z.record(z.string(), SearchCacheEntrySchema),
  })
  .strict()

const SessionCheckpointSchema = z
  .object({
    seedId: z.string().min(1),
    programId: z.string().min(1).nullable(),
    status: z.enum([
      "pending",
      "researching",
      "verifying",
      "published",
      "failed",
      "blocked",
      "paused",
    ]),
    verification: z.enum(["passed", "partial", "failed"]).nullable(),
    passedFields: z.array(z.string()),
    attempts: z.number().int().min(0),
    notes: z.string().nullable(),
    sources: z.array(z.string()),
    sourceHashes: z.record(z.string(), z.string()),
    lastResearchedAt: z.string().nullable(),
    turns: z.number().int().min(0),
    fetches: z.number().int().min(0),
    searches: z.number().int().min(0),
    inputTokens: z.number().int().min(0),
    outputTokens: z.number().int().min(0),
    lastError: z.string().nullable(),
    updatedAt: z.string(),
  })
  .strict()

const PipelineStateSchema = z
  .object({
    version: z.literal(1),
    run: RunCheckpointSchema.nullable(),
    pages: z.record(z.string(), PageHealthSchema),
    sources: z.record(z.string(), SourceHealthSchema),
    providers: z.record(z.string(), ProviderUsageSchema),
    // Optional so state written before discovery existed still loads.
    discovery: DiscoveryStateSchema.optional(),
    search: SearchStateSchema.optional(),
    // Optional so state written before session resume existed still loads.
    sessions: z.record(z.string(), SessionCheckpointSchema).optional(),
    lastSuccessfulRun: z.string().nullable(),
  })
  .strict()

export function emptyDiscovery(): DiscoveryState {
  return {
    seenUrls: {},
    queries: [],
    hostHealth: {},
    lastSearchAt: null,
    lastSearchAttemptAt: null,
  }
}

export function emptySearch(): SearchState {
  return { usage: {}, cache: {} }
}

export function emptyState(): PipelineState {
  return {
    version: 1,
    run: null,
    pages: {},
    sources: {},
    providers: {},
    discovery: emptyDiscovery(),
    search: emptySearch(),
    sessions: {},
    lastSuccessfulRun: null,
  }
}

/**
 * Shared mutable state used by the orchestrator and the router. Both write
 * through the same store, so an item checkpoint and a provider call cannot
 * clobber each other.
 */
export interface StateStore {
  /** A dry run may reuse a caller's memory store but never a file store. */
  readonly kind: "memory" | "file"
  get(): PipelineState
  set(next: PipelineState): void
}

export function createMemoryStore(initial: PipelineState = emptyState()): StateStore {
  let state = initial
  return {
    kind: "memory",
    get: () => state,
    set: (next) => {
      state = next
    },
  }
}

export function createFileStore(file: string, initial: PipelineState = loadState(file)): StateStore {
  let state = initial
  return {
    kind: "file",
    get: () => state,
    set: (next) => {
      state = next
      saveState(file, next)
    },
  }
}

export function loadState(file: string): PipelineState {
  if (!existsSync(file)) return emptyState()

  let raw: unknown
  try {
    raw = JSON.parse(readFileSync(file, "utf8"))
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    throw new StateError(`Invalid pipeline state at ${file}: ${message}`)
  }

  const parsed = PipelineStateSchema.safeParse(raw)
  if (!parsed.success) {
    throw new StateError(`Invalid pipeline state at ${file}: ${parsed.error.message}`)
  }
  return {
    ...parsed.data,
    discovery: parsed.data.discovery ?? emptyDiscovery(),
    search: parsed.data.search ?? emptySearch(),
    sessions: parsed.data.sessions ?? {},
  }
}

/** Atomic write: a crash never leaves a half-written checkpoint. */
export function saveState(file: string, state: PipelineState): void {
  mkdirSync(path.dirname(file), { recursive: true })
  const tmp = `${file}.tmp`
  writeFileSync(tmp, `${JSON.stringify(state, null, 2)}\n`)
  renameSync(tmp, file)
}

/** Page hashes are keyed per source so two programs may share one URL. */
export function itemKey(sourceId: string, url: string): string {
  return `${sourceId}::${url}`
}

/**
 * Keep a run that is still running or paused; start a fresh one after a
 * complete or failed run. Failed items carry their attempt count into the new
 * run so dead-lettering works across days; published items are re-checked.
 */
export function startOrResumeRun(
  state: PipelineState,
  runId: string,
  startedAt: string,
): PipelineState {
  if (state.run && (state.run.status === "running" || state.run.status === "paused")) {
    return state
  }

  const carried: Record<string, ItemCheckpoint> = {}
  for (const [key, item] of Object.entries(state.run?.items ?? {})) {
    // Carry dead items too: a dead-lettered page must stay skipped on later
    // runs, otherwise it is re-queued and the attempt budget never sticks.
    if (item.state === "failed" || item.state === "pending" || item.state === "dead") {
      carried[key] = item
    }
  }

  return {
    ...state,
    run: { runId, startedAt, status: "running", items: carried },
  }
}

export function updateItem(
  state: PipelineState,
  key: string,
  patch: Partial<ItemCheckpoint>,
): PipelineState {
  if (!state.run) {
    throw new StateError("Cannot update an item without an active run")
  }

  const previous: ItemCheckpoint = state.run.items[key] ?? {
    state: "pending",
    attempts: 0,
    hash: null,
    lastError: null,
    updatedAt: patch.updatedAt ?? new Date().toISOString(),
  }

  return {
    ...state,
    run: {
      ...state.run,
      items: {
        ...state.run.items,
        [key]: { ...previous, ...patch },
      },
    },
  }
}

/** Sessions are stored under the stable programId once a program exists. */
export function sessionKey(checkpoint: SessionCheckpoint): string {
  return checkpoint.programId ?? checkpoint.seedId
}

/**
 * Upsert one scholarship's session. When a seed matched a program, the entry
 * moves from the seed key to the program key so a renamed seed cannot orphan it.
 */
export function saveSession(
  state: PipelineState,
  checkpoint: SessionCheckpoint,
): PipelineState {
  const sessions = { ...state.sessions }
  if (checkpoint.programId !== null && checkpoint.programId !== checkpoint.seedId) {
    delete sessions[checkpoint.seedId]
  }
  sessions[sessionKey(checkpoint)] = checkpoint
  return { ...state, sessions }
}

/** Find a session by program first, then by the seed that produced it. */
export function findSession(
  state: PipelineState,
  programId: string | null,
  seedId: string,
): SessionCheckpoint | null {
  if (programId !== null) {
    const found = state.sessions[programId]
    if (found) return found
  }
  return state.sessions[seedId] ?? null
}

function providerUsage(state: PipelineState, providerId: ProviderId): ProviderUsage {
  return (
    state.providers[providerId] ?? {
      callsByDay: {},
      cooldownUntil: null,
      lastError: null,
    }
  )
}

export function recordProviderCall(
  state: PipelineState,
  providerId: ProviderId,
  day: string,
  keyLabel?: string,
): PipelineState {
  const usage = providerUsage(state, providerId)
  let keys = usage.keys
  if (keyLabel) {
    const keyData = keys?.[keyLabel] ?? {
      callsByDay: {},
      cooldownUntil: null,
      lastError: null,
    }
    keys = {
      ...keys,
      [keyLabel]: {
        ...keyData,
        callsByDay: {
          ...keyData.callsByDay,
          [day]: (keyData.callsByDay[day] ?? 0) + 1,
        },
      },
    }
  }

  return {
    ...state,
    providers: {
      ...state.providers,
      [providerId]: {
        ...usage,
        callsByDay: {
          ...usage.callsByDay,
          [day]: (usage.callsByDay[day] ?? 0) + 1,
        },
        ...(keys ? { keys } : {}),
      },
    },
  }
}

export function recordProviderTokens(
  state: PipelineState,
  providerId: ProviderId,
  day: string,
  keyLabel: string | undefined,
  usage: TokenUsage,
): PipelineState {
  const total = usage.inputTokens + usage.outputTokens
  if (total <= 0) return state

  const current = providerUsage(state, providerId)
  let keys = current.keys
  if (keyLabel) {
    const keyData = keys?.[keyLabel] ?? {
      callsByDay: {},
      cooldownUntil: null,
      lastError: null,
    }
    keys = {
      ...keys,
      [keyLabel]: {
        ...keyData,
        tokensByDay: {
          ...keyData.tokensByDay,
          [day]: (keyData.tokensByDay?.[day] ?? 0) + total,
        },
      },
    }
  }

  return {
    ...state,
    providers: {
      ...state.providers,
      [providerId]: {
        ...current,
        tokensByDay: {
          ...current.tokensByDay,
          [day]: (current.tokensByDay?.[day] ?? 0) + total,
        },
        ...(keys ? { keys } : {}),
      },
    },
  }
}

export function setProviderCooldown(
  state: PipelineState,
  providerId: ProviderId,
  until: string,
  lastError?: string | null,
): PipelineState {
  const usage = providerUsage(state, providerId)
  return {
    ...state,
    providers: {
      ...state.providers,
      [providerId]: {
        ...usage,
        cooldownUntil: until,
        lastError: lastError === undefined ? usage.lastError : lastError,
      },
    },
  }
}

export function setKeyCooldown(
  state: PipelineState,
  providerId: ProviderId,
  keyLabel: string,
  until: string,
  lastError?: string | null,
): PipelineState {
  const usage = providerUsage(state, providerId)
  const existingKey = usage.keys?.[keyLabel] ?? {
    callsByDay: {},
    cooldownUntil: null,
    lastError: null,
  }

  const updatedKey: KeyUsage = {
    ...existingKey,
    cooldownUntil: until,
    lastError: lastError === undefined ? existingKey.lastError : lastError,
  }

  const keys = {
    ...usage.keys,
    [keyLabel]: updatedKey,
  }

  return {
    ...state,
    providers: {
      ...state.providers,
      [providerId]: {
        ...usage,
        lastError: lastError === undefined ? usage.lastError : lastError,
        keys,
      },
    },
  }
}

/** Permanently retire one key until its secret changes. */
export function setKeyDisabled(
  state: PipelineState,
  providerId: ProviderId,
  keyLabel: string,
  at: string,
  lastError: string,
): PipelineState {
  const usage = providerUsage(state, providerId)
  const existingKey = usage.keys?.[keyLabel] ?? {
    callsByDay: {},
    cooldownUntil: null,
    lastError: null,
  }

  return {
    ...state,
    providers: {
      ...state.providers,
      [providerId]: {
        ...usage,
        keys: {
          ...usage.keys,
          [keyLabel]: {
            ...existingKey,
            disabledAt: at,
            cooldownUntil: null,
            lastFailureKind: "auth-permanent" as KeyFailureKind,
            lastError,
          },
        },
      },
    },
  }
}

/**
 * Record the identity of every configured key. A changed secret is a new key
 * for health purposes, so its cooldown and disable state reset, but its call
 * history stays: rotating a key must not silently reopen today's budget.
 */
export function syncKeyFingerprints(
  state: PipelineState,
  providers: Partial<Record<ProviderId, ProviderSettings>>,
): PipelineState {
  let next = state
  let changed = false

  for (const id of Object.keys(providers) as ProviderId[]) {
    const settings = providers[id]
    if (!settings) continue

    const configured =
      settings.keys && settings.keys.length > 0
        ? settings.keys
        : [{ label: `${id}:1`, apiKey: settings.apiKey }]

    const usage = providerUsage(next, id)
    let keys = usage.keys ?? {}
    let providerChanged = false

    for (const key of configured) {
      const fingerprint = keyFingerprint(key.apiKey)
      const existing = keys[key.label]

      if (!existing) {
        keys = {
          ...keys,
          [key.label]: {
            callsByDay: {},
            cooldownUntil: null,
            lastError: null,
            fingerprint,
          },
        }
        providerChanged = true
        continue
      }

      if (existing.fingerprint === fingerprint) continue

      const firstSeen = existing.fingerprint === null || existing.fingerprint === undefined
      keys = {
        ...keys,
        [key.label]: firstSeen
          ? { ...existing, fingerprint }
          : {
              ...existing,
              fingerprint,
              cooldownUntil: null,
              disabledAt: null,
              lastError: null,
              lastFailureKind: null,
            },
      }
      providerChanged = true
    }

    if (providerChanged) {
      next = {
        ...next,
        providers: {
          ...next.providers,
          [id]: { ...usage, keys },
        },
      }
      changed = true
    }
  }

  return changed ? next : state
}

/**
 * Record one classified key failure. A permanent auth failure retires the key;
 * any failure with a cooldown cools just that key. The organization is stored
 * on the key so a later quota error can cool its siblings.
 */
export function applyKeyFailure(
  state: PipelineState,
  providerId: ProviderId,
  keyLabel: string,
  failure: FailureClassification,
  at: Date,
  lastError: string,
): PipelineState {
  if (failure.kind === "auth-permanent") {
    return setKeyDisabled(state, providerId, keyLabel, at.toISOString(), lastError)
  }

  const usage = providerUsage(state, providerId)
  const existingKey = usage.keys?.[keyLabel] ?? {
    callsByDay: {},
    cooldownUntil: null,
    lastError: null,
  }
  const cooldownUntil =
    failure.cooldownMs === null
      ? existingKey.cooldownUntil
      : new Date(at.getTime() + failure.cooldownMs).toISOString()

  return {
    ...state,
    providers: {
      ...state.providers,
      [providerId]: {
        ...usage,
        keys: {
          ...usage.keys,
          [keyLabel]: {
            ...existingKey,
            cooldownUntil,
            lastFailureKind: failure.kind,
            lastError,
            ...(failure.orgId === null ? {} : { orgId: failure.orgId }),
          },
        },
      },
    },
  }
}

/**
 * A quota limit belongs to the organization, not the key. Cool every key that
 * shares it so the router does not rotate straight into the same limit, but
 * never disable a key for a limit that will reset.
 */
export function coolKeyGroup(
  state: PipelineState,
  providerId: ProviderId,
  orgId: string,
  until: string,
  lastError: string,
): PipelineState {
  const usage = providerUsage(state, providerId)
  if (!usage.keys) return state

  let changed = false
  const keys: Record<string, KeyUsage> = { ...usage.keys }
  for (const [label, key] of Object.entries(usage.keys)) {
    if (key.orgId !== orgId) continue
    keys[label] = {
      ...key,
      cooldownUntil: until,
      lastFailureKind: "quota",
      lastError,
    }
    changed = true
  }

  if (!changed) return state

  return {
    ...state,
    providers: {
      ...state.providers,
      [providerId]: { ...usage, keys },
    },
  }
}

export function keyReady(
  state: PipelineState,
  providerId: ProviderId,
  keyLabel: string,
  now: Date,
  // Pooled keys are cooled individually. A provider-wide cooldown left by an
  // older single-key config must not lock out healthy keys in the pool.
  ignoreProviderCooldown = false,
): boolean {
  const keyUsage = state.providers[providerId]?.keys?.[keyLabel]
  // A dead project or deleted service account stays disabled until the key
  // itself changes; a cooldown can never expire it back into service.
  if (keyUsage?.disabledAt) return false
  if (keyUsage && keyUsage.cooldownUntil !== null) {
    const untilMs = Date.parse(keyUsage.cooldownUntil)
    if (!Number.isNaN(untilMs) && untilMs > now.getTime()) {
      return false
    }
  }

  if (ignoreProviderCooldown) return true

  const providerUntil = state.providers[providerId]?.cooldownUntil
  if (providerUntil !== null && providerUntil !== undefined) {
    const providerUntilMs = Date.parse(providerUntil)
    if (!Number.isNaN(providerUntilMs) && providerUntilMs > now.getTime()) {
      return false
    }
  }

  return true
}

export function providerReady(
  state: PipelineState,
  providerId: ProviderId,
  now: Date,
): boolean {
  const usage = state.providers[providerId]
  if (!usage) return true

  if (usage.keys && Object.keys(usage.keys).length > 0) {
    // A pool is ready only when at least one of its keys is ready. Falling
    // through to the provider cooldown would keep a fully disabled pool open.
    return Object.keys(usage.keys).some((label) => keyReady(state, providerId, label, now))
  }

  const until = usage.cooldownUntil
  if (until === null || until === undefined) return true

  const untilMs = Date.parse(until)
  if (Number.isNaN(untilMs)) return true
  return untilMs <= now.getTime()
}

/** Total AI calls recorded on a Pakistan calendar day, across providers. */
export function callsOn(state: PipelineState, day: string): number {
  return Object.values(state.providers).reduce(
    (total, usage) => total + (usage.callsByDay[day] ?? 0),
    0,
  )
}

// ---------------------------------------------------------------------------
// Search usage and query cache
// ---------------------------------------------------------------------------

/** UTC month key, e.g. `2026-11`. Free search credits reset monthly. */
export function searchMonth(now: Date): string {
  return now.toISOString().slice(0, 7)
}

function searchUsageOf(
  state: PipelineState,
  provider: SearchProviderId,
): SearchProviderUsage {
  return (
    state.search?.usage[provider] ?? {
      callsByMonth: {},
      keys: {},
    }
  )
}

export function recordSearchCall(
  state: PipelineState,
  provider: SearchProviderId,
  keyLabel: string,
  month: string,
): PipelineState {
  const usage = searchUsageOf(state, provider)
  const key = usage.keys[keyLabel] ?? {
    callsByMonth: {},
    cooldownUntil: null,
    lastError: null,
  }

  const next: SearchProviderUsage = {
    ...usage,
    callsByMonth: {
      ...usage.callsByMonth,
      [month]: (usage.callsByMonth[month] ?? 0) + 1,
    },
    keys: {
      ...usage.keys,
      [keyLabel]: {
        ...key,
        callsByMonth: {
          ...key.callsByMonth,
          [month]: (key.callsByMonth[month] ?? 0) + 1,
        },
      },
    },
  }

  return {
    ...state,
    search: {
      usage: { ...state.search?.usage, [provider]: next },
      cache: state.search?.cache ?? {},
    },
  }
}

export function setSearchKeyCooldown(
  state: PipelineState,
  provider: SearchProviderId,
  keyLabel: string,
  until: string,
  lastError?: string | null,
): PipelineState {
  const usage = searchUsageOf(state, provider)
  const key = usage.keys[keyLabel] ?? {
    callsByMonth: {},
    cooldownUntil: null,
    lastError: null,
  }

  const next: SearchProviderUsage = {
    ...usage,
    keys: {
      ...usage.keys,
      [keyLabel]: {
        ...key,
        cooldownUntil: until,
        lastError: lastError === undefined ? key.lastError : lastError,
      },
    },
  }

  return {
    ...state,
    search: {
      usage: { ...state.search?.usage, [provider]: next },
      cache: state.search?.cache ?? {},
    },
  }
}

export function searchKeyReady(
  state: PipelineState,
  provider: SearchProviderId,
  keyLabel: string,
  now: Date,
): boolean {
  const until = state.search?.usage[provider]?.keys[keyLabel]?.cooldownUntil
  if (until === null || until === undefined) return true
  const untilMs = Date.parse(until)
  return Number.isNaN(untilMs) || untilMs <= now.getTime()
}

export function searchCallsThisMonth(
  state: PipelineState,
  provider: SearchProviderId,
  month: string,
): number {
  return state.search?.usage[provider]?.callsByMonth[month] ?? 0
}

export function searchCacheKey(provider: SearchProviderId, query: string): string {
  return `${provider}:${query.trim().toLowerCase()}`
}

export function getCachedSearch(
  state: PipelineState,
  provider: SearchProviderId,
  query: string,
  now: Date,
  ttlMs: number,
): SearchResult[] | null {
  const entry = state.search?.cache[searchCacheKey(provider, query)]
  if (!entry) return null
  const at = Date.parse(entry.at)
  if (Number.isNaN(at) || at + ttlMs < now.getTime()) return null
  return entry.results
}

export function setCachedSearch(
  state: PipelineState,
  provider: SearchProviderId,
  query: string,
  results: SearchResult[],
  now: Date,
  maxEntries = 200,
): PipelineState {
  const cache = {
    ...(state.search?.cache ?? {}),
    [searchCacheKey(provider, query)]: { at: now.toISOString(), results },
  }

  // Keep the cache bounded: drop entries older than seven days, then keep the
  // newest `maxEntries`.
  const cutoff = now.getTime() - 7 * 24 * 60 * 60_000
  const fresh = Object.entries(cache)
    .filter(([, entry]) => {
      const at = Date.parse(entry.at)
      return !Number.isNaN(at) && at >= cutoff
    })
    .sort(([, a], [, b]) => Date.parse(b.at) - Date.parse(a.at))
    .slice(0, maxEntries)

  return {
    ...state,
    search: {
      usage: state.search?.usage ?? {},
      cache: Object.fromEntries(fresh),
    },
  }
}

export interface PruneOptions {
  callHistoryDays?: number
  seenUrlDays?: number
  queryDays?: number
  maxQueries?: number
  searchCacheDays?: number
  /** Finished sessions older than this are dropped; unfinished ones stay. */
  sessionDays?: number
}

const DAY_MS = 24 * 60 * 60_000

function pruneCalls(
  callsByDay: Record<string, number>,
  cutoffDay: string,
): Record<string, number> {
  const kept: Record<string, number> = {}
  for (const [day, count] of Object.entries(callsByDay)) {
    if (day >= cutoffDay) kept[day] = count
  }
  return kept
}

/**
 * Keep the checkpoint bounded without touching the run in progress. Call
 * history, discovered URLs, queries, page health, and the search cache are
 * history; the current run and the source/key health are still live state.
 */
export function pruneState(
  state: PipelineState,
  now: Date,
  options: PruneOptions = {},
): PipelineState {
  const callHistoryDays = options.callHistoryDays ?? 35
  const seenUrlDays = options.seenUrlDays ?? 180
  const queryDays = options.queryDays ?? 365
  const maxQueries = options.maxQueries ?? 2_000
  const searchCacheDays = options.searchCacheDays ?? 7
  const sessionDays = options.sessionDays ?? 35

  const cutoffMs = (days: number): number => now.getTime() - days * DAY_MS
  const callCutoffDay = new Date(cutoffMs(callHistoryDays)).toISOString().slice(0, 10)
  const seenCutoff = cutoffMs(seenUrlDays)
  const queryCutoff = cutoffMs(queryDays)
  const cacheCutoff = cutoffMs(searchCacheDays)
  const sessionCutoff = cutoffMs(sessionDays)

  const providers: Record<string, ProviderUsage> = {}
  for (const [id, usage] of Object.entries(state.providers)) {
    const keys: Record<string, KeyUsage> = {}
    for (const [label, key] of Object.entries(usage.keys ?? {})) {
      keys[label] = {
        ...key,
        callsByDay: pruneCalls(key.callsByDay, callCutoffDay),
        ...(key.tokensByDay ? { tokensByDay: pruneCalls(key.tokensByDay, callCutoffDay) } : {}),
      }
    }
    providers[id] = {
      ...usage,
      callsByDay: pruneCalls(usage.callsByDay, callCutoffDay),
      ...(usage.tokensByDay ? { tokensByDay: pruneCalls(usage.tokensByDay, callCutoffDay) } : {}),
      ...(usage.keys ? { keys } : {}),
    }
  }

  const seenUrls: PipelineState["discovery"]["seenUrls"] = {}
  for (const [url, entry] of Object.entries(state.discovery.seenUrls)) {
    const at = Date.parse(entry.firstSeenAt)
    if (!Number.isNaN(at) && at >= seenCutoff) seenUrls[url] = entry
  }

  const recentQueries = state.discovery.queries.filter((query) => {
    const at = Date.parse(query.createdAt)
    return !Number.isNaN(at) && at >= queryCutoff
  })
  const keepQueryIndexes = new Set<number>()
  if (recentQueries.length > maxQueries) {
    recentQueries
      .map((query, index) => ({ query, index }))
      .sort((a, b) => {
        const diff = Date.parse(b.query.createdAt) - Date.parse(a.query.createdAt)
        return diff !== 0 ? diff : a.index - b.index
      })
      .slice(0, maxQueries)
      .forEach((item) => keepQueryIndexes.add(item.index))
  }
  const queries =
    recentQueries.length > maxQueries
      ? recentQueries.filter((_, index) => keepQueryIndexes.has(index))
      : recentQueries

  const pages: PipelineState["pages"] = {}
  for (const [url, page] of Object.entries(state.pages)) {
    const at = Date.parse(page.lastFetchedAt)
    if (!Number.isNaN(at) && at >= seenCutoff) pages[url] = page
  }

  let search = state.search
  if (search) {
    const cache: NonNullable<PipelineState["search"]>["cache"] = {}
    for (const [key, entry] of Object.entries(search.cache)) {
      const at = Date.parse(entry.at)
      if (!Number.isNaN(at) && at >= cacheCutoff) cache[key] = entry
    }
    search = { ...search, cache }
  }

  // A finished session (published, failed, or blocked) is history after the
  // window; a paused one still carries the notes the next run needs, so it is
  // never expired here.
  const sessions: PipelineState["sessions"] = {}
  for (const [key, session] of Object.entries(state.sessions)) {
    const finished =
      session.status === "published" || session.status === "failed" || session.status === "blocked"
    const at = Date.parse(session.updatedAt)
    if (!finished || Number.isNaN(at) || at >= sessionCutoff) sessions[key] = session
  }

  return {
    ...state,
    pages,
    providers,
    discovery: { ...state.discovery, seenUrls, queries },
    search,
    sessions,
  }
}
