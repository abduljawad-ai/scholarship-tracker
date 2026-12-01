// Per-scholarship verification. A second reasoning model checks the draft
// against the cited page excerpts, flags wrong fields, and may fix a field
// only when the excerpt clearly shows the value. Groq never verifies.
import { z } from "zod"
import { loadPrompt, renderPrompt } from "./prompts"
import type { Observation, ProgramDraft, SourceNote, SupportFact } from "./agent/types"
import { ProvidersExhaustedError } from "./router"
import type { AiRequest, ProviderId, Router } from "./types"

const VERIFY_PROVIDERS: ProviderId[] = ["cloudflare", "openrouter", "gemini"]
const EXCERPT_LIMIT = 4_000

export interface VerifyProblem {
  field: string
  problem: string
}

export interface VerifyResult {
  ok: boolean
  problems: VerifyProblem[]
  fixes: Record<string, unknown>
  passedFields: string[]
  provider: ProviderId
  keyLabel: string | null
  warning: string | null
}

const AnswerSchema = z
  .object({
    ok: z.boolean(),
    problems: z
      .array(
        z
          .object({ field: z.string().min(1), problem: z.string().min(1) })
          .strict(),
      )
      .optional(),
    fixes: z.record(z.string(), z.unknown()).optional(),
  })
  .strict()

function listLength(value: unknown): number {
  return Array.isArray(value) ? value.length : 0
}

/** Every non-null structured field in the draft, as field paths. */
export function structuredFields(draft: ProgramDraft): string[] {
  const fields: string[] = []
  for (const key of ["fundedLevels", "applicantStages", "fields"] as const) {
    if (listLength(draft[key]) > 0) fields.push(key)
  }
  for (const key of ["ageMax", "minDegree", "minMarks", "englishTest", "experienceYears"] as const) {
    if (draft.eligibility[key] !== null) fields.push(`eligibility.${key}`)
  }
  if (listLength(draft.eligibility.nationalities) > 0) fields.push("eligibility.nationalities")
  if (listLength(draft.eligibility.other) > 0) fields.push("eligibility.other")
  if (draft.funding.type !== "unknown") fields.push("funding.type")
  if (draft.funding.monthlyStipend !== null) fields.push("funding.monthlyStipend")
  if (draft.funding.currency !== null) fields.push("funding.currency")
  if (listLength(draft.funding.otherBenefits) > 0) fields.push("funding.otherBenefits")
  draft.cycles.forEach((cycle, index) => {
    for (const field of ["opens", "deadline", "resultsDate", "studyStart"] as const) {
      if (cycle.dates[field] !== null) fields.push(`cycles[${index}].dates.${field}`)
    }
    if (cycle.apply.url !== null) fields.push(`cycles[${index}].apply.url`)
    if (cycle.label !== null) fields.push(`cycles[${index}].label`)
  })
  return fields
}

export interface VerifyRequestInput {
  draft: ProgramDraft
  support: SupportFact[]
  sources: SourceNote[]
  excerpts: Observation[]
  promptsDir: string
}

export function buildVerifyRequest(input: VerifyRequestInput): AiRequest {
  const template = loadPrompt("verify-program", input.promptsDir)
  return {
    task: "verify",
    system: VERIFY_SYSTEM,
    user: renderPrompt(template, {
      draft: JSON.stringify(input.draft, null, 2),
      support: JSON.stringify(input.support, null, 2),
      sources: input.sources.map((note) => `- ${note.url} (${note.class})`).join("\n"),
      excerpts: input.excerpts
        .map(
          (excerpt) =>
            `--- ${excerpt.finalUrl} ---\n${excerpt.text.slice(0, EXCERPT_LIMIT)}`,
        )
        .join("\n\n"),
    }),
    temperature: 0,
    maxOutputTokens: 4096,
  }
}

const VERIFY_SYSTEM =
  "You verify one scholarship draft against the pages it cites. Return JSON only. Never invent a value."

function parseAnswer(text: string): { ok: boolean; problems: VerifyProblem[]; fixes: Record<string, unknown> } {
  const cleaned = text.replace(/```(?:json)?/gi, "").trim()
  const start = cleaned.search(/[[{]/)
  const end = Math.max(cleaned.lastIndexOf("}"), cleaned.lastIndexOf("]"))
  if (start === -1 || end <= start) throw new Error("No JSON object found in the verifier output")
  let raw: unknown
  try {
    raw = JSON.parse(cleaned.slice(start, end + 1))
  } catch (err) {
    throw new Error(`Invalid JSON from the verifier: ${err instanceof Error ? err.message : String(err)}`)
  }
  const parsed = AnswerSchema.safeParse(raw)
  if (!parsed.success) throw new Error(`Verifier schema violation: ${parsed.error.message}`)
  return {
    ok: parsed.data.ok,
    problems: parsed.data.problems ?? [],
    fixes: parsed.data.fixes ?? {},
  }
}

/** Read a dotted path like `cycles[0].dates.deadline` from the draft. */
function readPath(draft: ProgramDraft, path: string): unknown {
  const parts = path.replace(/\[(\d+)\]/g, ".$1").split(".").filter(Boolean)
  let current: unknown = draft
  for (const part of parts) {
    if (current === null || typeof current !== "object") return undefined
    current = (current as Record<string, unknown>)[part]
  }
  return current
}

/** Write a dotted path only when every parent exists. */
function writePath(draft: ProgramDraft, path: string, value: unknown): boolean {
  const parts = path.replace(/\[(\d+)\]/g, ".$1").split(".").filter(Boolean)
  let current: unknown = draft
  for (const part of parts.slice(0, -1)) {
    if (current === null || typeof current !== "object") return false
    current = (current as Record<string, unknown>)[part]
  }
  if (current === null || typeof current !== "object") return false
  ;(current as Record<string, unknown>)[parts[parts.length - 1]!] = value
  return true
}

/** Apply verifier fixes for paths that exist in the draft. */
export function applyVerifierFixes(
  draft: ProgramDraft,
  fixes: Record<string, unknown>,
): ProgramDraft {
  const next = structuredClone(draft)
  for (const [path, value] of Object.entries(fixes)) {
    const current = readPath(next, path)
    if (current === undefined) continue
    if (value === null) {
      // A fix may clear a scalar, but it must never break the draft shape:
      // an array becomes empty, and an object (a cycle) is kept as it is.
      if (Array.isArray(current)) {
        writePath(next, path, [])
        continue
      }
      if (current !== null && typeof current === "object") continue
    }
    writePath(next, path, value)
  }
  return next
}

/** Every non-null field, minus flagged fields, plus fixed fields. */
export function computePassedFields(
  draft: ProgramDraft,
  problems: VerifyProblem[],
  fixes: Record<string, unknown>,
): string[] {
  const flagged = new Set(problems.map((problem) => problem.field))
  const passed = structuredFields(draft).filter((field) => !flagged.has(field))
  for (const field of Object.keys(fixes)) {
    if (!passed.includes(field)) passed.push(field)
  }
  return passed
}

/** The verify routing order for a research provider, excluding Groq. */
export function verifyRoutingFor(researchProvider: ProviderId): ProviderId[] {
  return VERIFY_PROVIDERS.filter((id) => id !== researchProvider && id !== "groq")
}

export interface VerifyDeps {
  router: Router
  draft: ProgramDraft
  support: SupportFact[]
  sources: SourceNote[]
  excerpts: Observation[]
  researchProvider: ProviderId
  promptsDir: string
  today: string
  repair?: (problems: VerifyProblem[]) => Promise<ProgramDraft | null>
}

export async function verifyProgram(deps: VerifyDeps): Promise<VerifyResult> {
  const fullRequest = buildVerifyRequest({
    draft: deps.draft,
    support: deps.support,
    sources: deps.sources,
    excerpts: deps.excerpts,
    promptsDir: deps.promptsDir,
  })

  // Verification is a check against page text. With no page read there is
  // nothing to check, so no field can pass.
  if (deps.excerpts.length === 0) {
    return {
      ok: false,
      problems: [],
      fixes: {},
      passedFields: [],
      provider: deps.researchProvider,
      keyLabel: null,
      warning: "no excerpts",
    }
  }

  // Do not conclude "no verifier" from a busy key: another session may hold
  // every ready key right now. The scheduler queues this call until one frees
  // up, so concurrent verifications wait instead of failing closed.
  let draft = deps.draft
  let response
  try {
    response = await deps.router.complete(fullRequest)
  } catch (err) {
    return {
      ok: false,
      problems: [],
      fixes: {},
      // No verifier means no field is verified: fail closed, never publish on
      // the strength of the research model alone.
      passedFields: [],
      provider: deps.researchProvider,
      keyLabel: null,
      warning:
        err instanceof ProvidersExhaustedError
          ? `no-verifier: ${err.message}`
          : err instanceof Error
            ? err.message
            : String(err),
    }
  }
  const provider = response.providerId
  const warning =
    provider === deps.researchProvider ? "same-provider-key" : null

  let answer
  try {
    answer = parseAnswer(response.text)
  } catch (err) {
    return {
      ok: false,
      problems: [],
      fixes: {},
      passedFields: [],
      provider,
      keyLabel: response.keyLabel ?? null,
      warning: err instanceof Error ? err.message : String(err),
    }
  }

  draft = applyVerifierFixes(draft, answer.fixes)

  if (!answer.ok && answer.problems.length > 0 && deps.repair) {
    const repaired = await deps.repair(answer.problems)
    if (repaired) draft = repaired
  }

  return {
    ok: answer.ok && answer.problems.length === 0,
    problems: answer.problems,
    fixes: answer.fixes,
    passedFields: computePassedFields(draft, answer.problems, answer.fixes),
    provider,
    keyLabel: response.keyLabel ?? null,
    warning,
  }
}