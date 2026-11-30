// Batch verification: one extraction's facts go to the second model in one
// call. A missing, duplicate, malformed, or disagreed answer never verifies.
import { z } from "zod"
import { loadPrompt, renderPrompt } from "./prompts"
import { buildVerifierExcerpt } from "./text"
import {
  VerificationParseError,
  finalizeVerification,
  precheckFact,
  verifyFact,
  type VerifiableFact,
  type VerifyOptions,
  type VerifyResult,
} from "./verify"
import type { AiRequest, PageSnapshot, ProviderId, Router } from "./types"

export interface VerifyFactInput {
  id: string
  fact: VerifiableFact
}

const VERIFY_BATCH_SYSTEM =
  "You verify a batch of extracted facts against one official page. Return JSON only. Never use outside knowledge."

const BatchDecisionSchema = z
  .object({
    id: z.string().min(1),
    agreed: z.boolean(),
    quote: z.string().min(1).nullable(),
    reason: z.string().min(1),
  })
  .strict()

const BatchSchema = z
  .object({
    results: z.array(BatchDecisionSchema),
  })
  .strict()

export function buildBatchVerifyRequest(
  facts: VerifyFactInput[],
  snapshot: PageSnapshot,
  promptsDir: string,
): AiRequest {
  const template = loadPrompt("verify-batch", promptsDir)
  const lines = facts.map((item) =>
    JSON.stringify({
      id: item.id,
      field: item.fact.field,
      value: item.fact.value,
      quote: item.fact.quote,
      sourceUrl: item.fact.sourceUrl,
    }),
  )
  const user = renderPrompt(template, {
    facts: lines.join("\n"),
    pageText: buildVerifierExcerpt(
      snapshot.text,
      facts.map((item) => item.fact.quote),
    ),
  })

  return {
    task: "verify",
    system: VERIFY_BATCH_SYSTEM,
    user,
    temperature: 0,
    maxOutputTokens: 2048,
  }
}

export function parseBatchVerification(
  text: string,
  expectedIds: string[],
): Map<string, { agreed: boolean; quote: string | null; reason: string }> {
  const cleaned = text.replace(/```(?:json)?/gi, "").trim()
  const start = cleaned.indexOf("{")
  const end = cleaned.lastIndexOf("}")
  if (start === -1 || end <= start) {
    throw new VerificationParseError("No JSON object found in the batch verifier output")
  }

  let raw: unknown
  try {
    raw = JSON.parse(cleaned.slice(start, end + 1))
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    throw new VerificationParseError(`Invalid JSON from the batch verifier: ${message}`)
  }

  const parsed = BatchSchema.safeParse(raw)
  if (!parsed.success) {
    throw new VerificationParseError(`Batch verifier schema violation: ${parsed.error.message}`)
  }

  const expected = new Set(expectedIds)
  const decisions = new Map<string, { agreed: boolean; quote: string | null; reason: string }>()

  for (const result of parsed.data.results) {
    if (decisions.has(result.id)) {
      throw new VerificationParseError(`The batch verifier returned duplicate id "${result.id}"`)
    }
    // An id we did not ask about cannot verify anything.
    if (!expected.has(result.id)) continue
    decisions.set(result.id, {
      agreed: result.agreed,
      quote: result.quote,
      reason: result.reason,
    })
  }

  return decisions
}

function provisional(reason: string): VerifyResult {
  return { status: "provisional", reason }
}

/**
 * Verify every fact from one extraction with one call, falling back to the
 * single-fact path only when the batch call cannot be used.
 */
export async function verifyFacts(
  router: Router,
  facts: VerifyFactInput[],
  snapshot: PageSnapshot,
  extractorProviders: ProviderId | ProviderId[],
  promptsDir: string,
  options: VerifyOptions = {},
): Promise<Map<string, VerifyResult>> {
  const ids = new Set<string>()
  for (const item of facts) {
    if (ids.has(item.id)) {
      throw new VerificationParseError(`Duplicate fact id "${item.id}"`)
    }
    ids.add(item.id)
  }

  const excluded = Array.isArray(extractorProviders) ? extractorProviders : [extractorProviders]
  const results = new Map<string, VerifyResult>()
  const eligible: VerifyFactInput[] = []

  for (const item of facts) {
    const prechecked = await precheckFact(item.fact, snapshot, options)
    if (prechecked) results.set(item.id, prechecked)
    else eligible.push(item)
  }

  if (eligible.length === 0) return results

  if (router.available("verify", excluded).length === 0) {
    for (const item of eligible) {
      results.set(item.id, provisional("No second provider is available to verify this fact"))
    }
    return results
  }

  let batch: Map<string, { agreed: boolean; quote: string | null; reason: string }> | null = null
  try {
    const response = await router.complete(
      buildBatchVerifyRequest(eligible, snapshot, promptsDir),
      { exclude: excluded },
    )
    batch = parseBatchVerification(
      response.text,
      eligible.map((item) => item.id),
    )
  } catch {
    // A transport or parse failure is not a verdict. Ask one fact at a time,
    // which gives each fact its own chance to be verified safely.
    batch = null
  }

  if (batch === null) {
    for (const item of eligible) {
      results.set(
        item.id,
        await verifyFact(router, item.fact, snapshot, excluded, promptsDir, options),
      )
    }
    return results
  }

  for (const item of eligible) {
    const decision = batch.get(item.id)
    if (!decision) {
      results.set(
        item.id,
        provisional("The verifier did not return a decision for this fact"),
      )
      continue
    }
    results.set(item.id, finalizeVerification(item.fact, decision, snapshot))
  }

  return results
}
