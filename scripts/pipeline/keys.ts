// Operator CLI for key health. It never prints a secret: state stores only a
// truncated fingerprint, and the table shows labels, health and counts.
import { pathToFileURL } from "node:url"
import { todayInPakistan } from "../../src/lib/cycle-status"
import { loadConfig } from "./config"
import { classifyFailure } from "./failure"
import type { FetchLike } from "./http"
import { defaultLimits, LIMIT_ENV_PREFIX } from "./limits"
import { createProvider } from "./providers"
import {
  applyKeyFailure,
  coolKeyGroup,
  createFileStore,
  recordProviderCall,
  syncKeyFingerprints,
  type StateStore,
} from "./state"
import type { AiRequest, PipelineConfig, ProviderId } from "./types"

export type KeysCommand =
  | { command: "status"; json: boolean }
  | { command: "check"; live: boolean; json: boolean }
  | { command: "limits"; json: boolean }
  | { command: "reset"; label: string }

export function parseKeysArgs(argv: string[]): KeysCommand {
  const [command, ...rest] = argv
  if (command === "status") {
    let json = false
    for (const arg of rest) {
      if (arg === "--json") json = true
      else throw new Error(`Unknown option for status: ${arg}`)
    }
    return { command: "status", json }
  }
  if (command === "limits") {
    let json = false
    for (const arg of rest) {
      if (arg === "--json") json = true
      else throw new Error(`Unknown option for limits: ${arg}`)
    }
    return { command: "limits", json }
  }
  if (command === "check") {
    let live = false
    let json = false
    for (const arg of rest) {
      if (arg === "--live") live = true
      else if (arg === "--json") json = true
      else throw new Error(`Unknown option for check: ${arg}`)
    }
    return { command: "check", live, json }
  }
  if (command === "reset") {
    const label = rest[0]
    if (!label) throw new Error("reset needs a key label, for example gemini:3")
    if (rest.length > 1) throw new Error(`Unknown option for reset: ${rest[1]}`)
    return { command: "reset", label }
  }
  throw new Error(`Unknown command: ${command ?? "(none)"}. Use status, check, or reset.`)
}

export interface KeyStatusRow {
  provider: ProviderId
  label: string
  fingerprint: string | null
  orgId: string | null
  callsToday: number
  cooldownUntil: string | null
  disabledAt: string | null
  lastError: string | null
  configured: boolean
}

export interface KeysCliDeps {
  store?: StateStore
  fetchImpl?: FetchLike
  write?: (line: string) => void
  now?: () => Date
}

export interface LimitsRow {
  provider: ProviderId
  model: string | null
  rpm: number
  rpd: number
  tpm: number
  tpd: number
  scope: string
  /** "env" when any of the four vendor variables overrides the default. */
  source: "env" | "default"
  overrides: string[]
}

/**
 * The effective table the scheduler will lease against. Every configured
 * provider appears, plus the unconfigured ones so a missing key is visible.
 */
export function buildLimitsRows(
  config: PipelineConfig,
  env: Record<string, string | undefined>,
): LimitsRow[] {
  const rows: LimitsRow[] = []
  const providers = Object.keys(LIMIT_ENV_PREFIX) as ProviderId[]
  for (const provider of providers) {
    const entry = config.limits?.[provider] ?? defaultLimits(provider, "")
    const prefix = LIMIT_ENV_PREFIX[provider]
    const overrides = ["RPM", "RPD", "TPM", "TPD"]
      .map((suffix) => `${prefix}_${suffix}`)
      .filter((name) => env[name] !== undefined)
    rows.push({
      provider,
      model: config.providers[provider]?.model ?? null,
      rpm: entry.limits.rpm,
      rpd: entry.limits.rpd,
      tpm: entry.limits.tpm,
      tpd: entry.limits.tpd,
      scope: entry.scope,
      source: overrides.length > 0 ? "env" : "default",
      overrides,
    })
  }
  return rows
}

export function formatLimits(rows: LimitsRow[]): string {
  const header = [
    "PROVIDER".padEnd(10),
    "MODEL".padEnd(20),
    "RPM".padStart(5),
    "RPD".padStart(6),
    "TPM".padStart(9),
    "TPD".padStart(10),
    "SCOPE".padEnd(8),
    "SOURCE",
  ].join("  ")

  const body = rows.map((row) =>
    [
      row.provider.padEnd(10),
      (row.model ?? "(not configured)").padEnd(20),
      String(row.rpm).padStart(5),
      String(row.rpd).padStart(6),
      String(row.tpm).padStart(9),
      String(row.tpd).padStart(10),
      row.scope.padEnd(8),
      row.source === "env" ? `env (${row.overrides.join(", ")})` : "default",
    ].join("  "),
  )

  return [
    header,
    ...body,
    "",
    "A 0 means that window is not enforced. The scheduler also honours retry-after,",
    "which is the real limit when this table is wrong.",
  ].join("\n")
}

export function formatKeyStatus(rows: KeyStatusRow[]): string {
  const header = [
    "PROVIDER".padEnd(10),
    "LABEL".padEnd(12),
    "STATE".padEnd(12),
    "CALLS".padStart(5),
    "ORG".padEnd(10),
    "FINGERPRINT".padEnd(16),
    "LAST ERROR",
  ].join("  ")

  const body = rows.map((row) => {
    const state = row.disabledAt ? "disabled" : row.cooldownUntil ? "cooling" : "ready"
    return [
      row.provider.padEnd(10),
      row.label.padEnd(12),
      (row.configured ? state : "retired").padEnd(12),
      String(row.callsToday).padStart(5),
      (row.orgId ?? "-").padEnd(10),
      (row.fingerprint ?? "-").padEnd(16),
      row.lastError ?? "-",
    ].join("  ")
  })

  return [header, ...body].join("\n")
}

function configuredKeys(config: PipelineConfig): Array<{
  provider: ProviderId
  label: string
  apiKey: string
}> {
  const keys: Array<{ provider: ProviderId; label: string; apiKey: string }> = []
  for (const id of Object.keys(config.providers) as ProviderId[]) {
    const settings = config.providers[id]
    if (!settings) continue
    const pool =
      settings.keys && settings.keys.length > 0
        ? settings.keys
        : [{ label: `${id}:1`, apiKey: settings.apiKey }]
    for (const key of pool) keys.push({ provider: id, label: key.label, apiKey: key.apiKey })
  }
  return keys
}

function buildStatusRows(
  synced: ReturnType<StateStore["get"]>,
  config: PipelineConfig,
  day: string,
): KeyStatusRow[] {
  const rows: KeyStatusRow[] = []
  const configured = new Set<string>()

  for (const key of configuredKeys(config)) {
    const usage = synced.providers[key.provider]?.keys?.[key.label]
    configured.add(`${key.provider}:${key.label}`)
    rows.push({
      provider: key.provider,
      label: key.label,
      fingerprint: usage?.fingerprint ?? null,
      orgId: usage?.orgId ?? null,
      callsToday: usage?.callsByDay[day] ?? 0,
      cooldownUntil: usage?.cooldownUntil ?? null,
      disabledAt: usage?.disabledAt ?? null,
      lastError: usage?.lastError ?? null,
      configured: true,
    })
  }

  for (const provider of Object.keys(synced.providers) as ProviderId[]) {
    const keys = synced.providers[provider]?.keys
    if (!keys) continue
    for (const [label, usage] of Object.entries(keys)) {
      if (configured.has(`${provider}:${label}`)) continue
      rows.push({
        provider,
        label,
        fingerprint: usage.fingerprint ?? null,
        orgId: usage.orgId ?? null,
        callsToday: usage.callsByDay[day] ?? 0,
        cooldownUntil: usage.cooldownUntil,
        disabledAt: usage.disabledAt ?? null,
        lastError: usage.lastError,
        configured: false,
      })
    }
  }

  return rows
}

const PROBE: AiRequest = {
  task: "extract",
  // Groq always sends response_format: json_object, and its validator rejects a
  // bare object as the whole prompt. Ask for the object in words, and leave room
  // for a reasoning model to answer.
  system: "You are a JSON API. Reply with a single JSON object and no other text.",
  user: 'Return this object: {"ok": true}',
  temperature: 0,
  maxOutputTokens: 256,
}

export async function runKeysCli(
  argv: string[],
  env: Record<string, string | undefined>,
  deps: KeysCliDeps = {},
): Promise<number> {
  const command = parseKeysArgs(argv)
  const write = deps.write ?? ((line: string) => console.log(line))
  const now = deps.now ?? (() => new Date())
  const config = loadConfig(env)
  const store = deps.store ?? createFileStore(config.statePath)
  const fetchImpl = deps.fetchImpl ?? fetch

  if (command.command === "status") {
    // Sync in memory only: a rotated secret shows its reset health without
    // writing the real state as a side effect of looking.
    const synced = syncKeyFingerprints(store.get(), config.providers)
    const rows = buildStatusRows(synced, config, todayInPakistan(now()))
    write(command.json ? JSON.stringify(rows, null, 2) : formatKeyStatus(rows))
    return 0
  }

  if (command.command === "limits") {
    const rows = buildLimitsRows(config, env)
    write(command.json ? JSON.stringify(rows, null, 2) : formatLimits(rows))
    return 0
  }

  if (command.command === "reset") {
    const provider = command.label.split(":")[0] as ProviderId
    const usage = store.get().providers[provider]
    const key = usage?.keys?.[command.label]
    if (!usage || !key) {
      write(`Unknown key label: ${command.label}`)
      return 2
    }
    store.set({
      ...store.get(),
      providers: {
        ...store.get().providers,
        [provider]: {
          ...usage,
          keys: {
            ...usage.keys,
            [command.label]: {
              ...key,
              cooldownUntil: null,
              disabledAt: null,
              lastError: null,
              lastFailureKind: null,
            },
          },
        },
      },
    })
    write(`Reset ${command.label}. It is ready on the next run.`)
    return 0
  }

  if (!command.live) {
    write("Pass --live to make one small API call per configured key.")
    return 2
  }

  store.set(syncKeyFingerprints(store.get(), config.providers))

  const results: Array<Record<string, unknown>> = []
  let permanent = false

  for (const key of configuredKeys(config)) {
    const settings = config.providers[key.provider]
    if (!settings) continue
    const provider = createProvider(
      key.provider,
      { ...settings, apiKey: key.apiKey },
      fetchImpl,
    )

    try {
      await provider.complete(PROBE, AbortSignal.timeout(20_000))
      store.set(
        recordProviderCall(store.get(), key.provider, todayInPakistan(now()), key.label),
      )
      write(`PASS ${key.label}`)
      results.push({ label: key.label, status: "pass" })
    } catch (err) {
      const failure = classifyFailure(err)
      const message = err instanceof Error ? err.message : String(err)
      const at = now()
      const until =
        failure.cooldownMs === null
          ? null
          : new Date(at.getTime() + failure.cooldownMs).toISOString()

      store.set(applyKeyFailure(store.get(), key.provider, key.label, failure, at, message))
      if (failure.kind === "quota" && failure.orgId !== null && until !== null) {
        store.set(coolKeyGroup(store.get(), key.provider, failure.orgId, until, message))
      }
      if (failure.kind === "auth-permanent") permanent = true
      write(
        `FAIL ${key.label} ${failure.kind} ${failure.orgId ?? "-"} ${failure.retryAfterMs ?? "-"}`,
      )
      results.push({
        label: key.label,
        status: "fail",
        kind: failure.kind,
        orgId: failure.orgId,
        retryAfterMs: failure.retryAfterMs,
      })
    }
  }

  if (command.json) write(JSON.stringify(results, null, 2))
  return permanent ? 1 : 0
}

const invokedDirectly =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href

if (invokedDirectly) {
  runKeysCli(process.argv.slice(2), process.env)
    .then((code) => {
      process.exitCode = code
    })
    .catch((err) => {
      console.error(err instanceof Error ? err.message : err)
      process.exitCode = 2
    })
}
