// Per-model rate limits. The scheduler leases keys against these windows so
// parallel sessions never overshoot a provider's RPM/RPD/TPM/TPD.
import type { ModelLimits, LimitEntry } from "./types"
import type { ProviderId } from "./types"

/**
 * The §11 limits table. Free tiers change; env overrides (`GEMINI_RPM`, ...)
 * are the escape hatch when a provider adjusts a quota.
 */
const DEFAULT_LIMITS: Record<ProviderId, ModelLimits> = {
  groq: { rpm: 30, rpd: 1000, tpm: 8000, tpd: 200_000 },
  cloudflare: { rpm: 20, rpd: 100, tpm: 0, tpd: 0 },
  openrouter: { rpm: 20, rpd: 50, tpm: 0, tpd: 0 },
  gemini: { rpm: 10, rpd: 250, tpm: 250_000, tpd: 1_000_000 },
}

const SCOPE: Record<ProviderId, LimitEntry["scope"]> = {
  groq: "org",
  cloudflare: "account",
  openrouter: "account",
  gemini: "project",
}

export const LIMIT_ENV_PREFIX: Record<ProviderId, string> = {
  groq: "GROQ",
  cloudflare: "CLOUDFLARE",
  openrouter: "OPENROUTER",
  gemini: "GEMINI",
}

function envInt(env: Record<string, string | undefined>, name: string, fallback: number): number {
  const raw = env[name]
  if (raw === undefined) return fallback
  const value = Number.parseInt(raw, 10)
  return Number.isFinite(value) && value >= 0 ? value : fallback
}

export function defaultLimits(providerId: ProviderId, model: string): LimitEntry {
  const base = DEFAULT_LIMITS[providerId]
  return {
    providerId,
    model,
    limits: { ...base },
    scope: SCOPE[providerId],
  }
}

/** Apply env overrides on top of the defaults for every configured provider. */
export function loadLimits(
  env: Record<string, string | undefined>,
): Partial<Record<ProviderId, LimitEntry>> {
  const out: Partial<Record<ProviderId, LimitEntry>> = {}
  for (const id of Object.keys(DEFAULT_LIMITS) as ProviderId[]) {
    const entry = defaultLimits(id, "")
    const prefix = LIMIT_ENV_PREFIX[id]
    entry.limits = {
      rpm: envInt(env, `${prefix}_RPM`, entry.limits.rpm),
      rpd: envInt(env, `${prefix}_RPD`, entry.limits.rpd),
      tpm: envInt(env, `${prefix}_TPM`, entry.limits.tpm),
      tpd: envInt(env, `${prefix}_TPD`, entry.limits.tpd),
    }
    out[id] = entry
  }
  return out
}