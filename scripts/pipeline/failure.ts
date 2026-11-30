// Classify a provider failure once, so every caller agrees on whether a key is
// cooling, permanently dead, or just had a bad request.
import {
  ProviderAuthError,
  ProviderQuotaError,
  ProviderRequestError,
  parseRetryHint,
} from "./http"
import type { KeyFailureKind } from "./types"

export type FailureKind = KeyFailureKind

export interface FailureClassification {
  kind: FailureKind
  cooldownMs: number | null
  retryAfterMs: number | null
  orgId: string | null
}

// Local cooldowns, not vendor quotas. Groq reports its own retry hint; when it
// does not, fifteen minutes keeps a run from hammering a shared organization.
export const QUOTA_COOLDOWN_MS = 15 * 60_000
export const AUTH_COOLDOWN_MS = 24 * 60 * 60_000

export const PERMANENT_AUTH_PATTERNS = [
  /Consumer 'projects\/\d+' has been suspended/i,
  /bound service account is deleted or disabled/i,
  /free tier is not available for this project/i,
  /API key not valid|API_KEY_INVALID|invalid api key/i,
]

/**
 * Groq names the organization in a 429, both as `org_...` in backticks and in
 * quoted prose. A cooldown that ignores it cools one key while its siblings in
 * the same organization keep burning the shared limit.
 */
export function parseOrgId(message: string | null): string | null {
  if (!message) return null
  const backtick = /organization\s+`([^`]+)`/i.exec(message)
  if (backtick?.[1]) return backtick[1]
  const quoted = /organization\s+["']?(org_[a-z0-9]+)["']?/i.exec(message)
  return quoted?.[1] ?? null
}

export function classifyFailure(err: unknown): FailureClassification {
  const message = err instanceof Error ? err.message : String(err)

  if (PERMANENT_AUTH_PATTERNS.some((pattern) => pattern.test(message))) {
    return { kind: "auth-permanent", cooldownMs: null, retryAfterMs: null, orgId: null }
  }

  if (err instanceof ProviderQuotaError) {
    const retryAfterMs = err.retryAfterMs ?? parseRetryHint(message)
    return {
      kind: "quota",
      cooldownMs: retryAfterMs ?? QUOTA_COOLDOWN_MS,
      retryAfterMs,
      orgId: parseOrgId(message),
    }
  }

  if (err instanceof ProviderAuthError) {
    return {
      kind: "auth-transient",
      cooldownMs: AUTH_COOLDOWN_MS,
      retryAfterMs: null,
      orgId: null,
    }
  }

  if (err instanceof ProviderRequestError) {
    return { kind: "request", cooldownMs: null, retryAfterMs: null, orgId: null }
  }

  return { kind: "network", cooldownMs: null, retryAfterMs: null, orgId: null }
}
