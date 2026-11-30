// One parser for every provider key pool. Gemini, Groq, and Exa all accept a
// delimited list, numbered variables, or a legacy single key; keeping the
// labelling rules in one place stops the three copies from drifting.

import { createHash } from "node:crypto"
import type { ProviderKeyConfig } from "./types"

/** A stable, non-reversible identity for a key. Never store the key itself. */
export function keyFingerprint(apiKey: string): string {
  return createHash("sha256").update(apiKey).digest("hex").slice(0, 16)
}

export interface KeyPoolOptions {
  /** Delimited list variable, e.g. `GEMINI_API_KEYS`. */
  listVar: string
  /** Numbered prefix, e.g. `GEMINI_API_KEY_` for `GEMINI_API_KEY_1`. */
  numberedPrefix: string
  /** Legacy single variable, e.g. `GEMINI_API_KEY`. */
  singleVar: string
  /** Label prefix, e.g. `gemini` produces `gemini:1`. */
  labelPrefix: string
}

export function parseKeyPool(
  env: Record<string, string | undefined>,
  options: KeyPoolOptions,
): ProviderKeyConfig[] {
  const { listVar, numberedPrefix, singleVar, labelPrefix } = options
  const keys: ProviderKeyConfig[] = []
  const seen = new Set<string>()
  const usedLabels = new Set<string>()

  const add = (rawKey: string, preferredLabel?: string): void => {
    const trimmed = rawKey.trim()
    if (!trimmed || seen.has(trimmed)) return
    seen.add(trimmed)

    let label = preferredLabel
    if (!label || usedLabels.has(label)) {
      let index = 1
      while (usedLabels.has(`${labelPrefix}:${index}`)) index += 1
      label = `${labelPrefix}:${index}`
    }
    usedLabels.add(label)
    keys.push({ label, apiKey: trimmed })
  }

  // Numbered keys are parsed first so their labels match their indices even
  // when a delimited list is also configured.
  const numbered: number[] = []
  for (const name of Object.keys(env)) {
    const match = new RegExp(`^${escapeRegExp(numberedPrefix)}(\\d+)$`).exec(name)
    if (match) numbered.push(Number.parseInt(match[1]!, 10))
  }
  numbered.sort((a, b) => a - b)
  for (const index of numbered) {
    const value = env[`${numberedPrefix}${index}`]
    if (value) add(value, `${labelPrefix}:${index}`)
  }

  if (env[listVar]) {
    for (const part of env[listVar]!.split(/[\r\n,;]+/)) add(part)
  }

  if (env[singleVar]) {
    add(env[singleVar]!, keys.length === 0 ? `${labelPrefix}:1` : `${labelPrefix}:default`)
  }

  return keys
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}
