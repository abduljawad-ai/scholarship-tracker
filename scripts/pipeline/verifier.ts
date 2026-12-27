// Per-scholarship verification. A second reasoning model checks the draft
// against the cited page excerpts, flags wrong fields, and may fix a field
// only when the excerpt clearly shows the value. Groq never verifies.
import { z } from "zod"
import {
  normalizeApplyUrl,
  normalizeBoolean,
  normalizeDate,
  normalizeFundingType,
  normalizeLevel,
  normalizeLevels,
  normalizeNumber,
  normalizeText,
  normalizeTextList,
} from "./publish"
import { loadPrompt, renderPrompt } from "./prompts"
import { renderReferenceText } from "../../src/lib/render-reference"
import type { Observation, ProgramDraft, SourceNote, SupportFact } from "./agent/types"
import { toJsonSchema } from "./json-schema"
import { packText } from "./pack"
import { ProvidersExhaustedError } from "./router"
import { buildVerifierExcerpt, normalizeText as matchText, normalizeUrl, quoteAppearsIn } from "./text"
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
  /**
   * True only when the verifier ran on a different vendor than research.
   * A second call on the same provider is not independent verification.
   */
  independent: boolean
  /** 1 when the reply parsed into an answer, 0 when the call was wasted. */
  turns: number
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

/** The schema Gemini constrains the verifier reply to. */
export const VERIFY_RESPONSE_SCHEMA = toJsonSchema(AnswerSchema)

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
  if (draft.funding.tuitionCovered !== null) fields.push("funding.tuitionCovered")
  if (draft.funding.monthlyStipend !== null) fields.push("funding.monthlyStipend")
  if (draft.funding.currency !== null) fields.push("funding.currency")
  if (listLength(draft.funding.otherBenefits) > 0) fields.push("funding.otherBenefits")
  for (const key of ["steps", "documents", "tips", "timeline"] as const) {
    if (listLength(draft.guide[key]) > 0) fields.push(`guide.${key}`)
  }
  if (listLength(draft.details) > 0) fields.push("details")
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
  /** ISO date. The verifier cannot judge "in the future" without it. */
  today: string
}

export function buildVerifyRequest(input: VerifyRequestInput): AiRequest {
  const template = loadPrompt("verify-program", input.promptsDir)
  // The sources are rendered separately as URLs. Repeating them inside the
  // draft gives the verifier a `lastVerified` date it reads as a claim and
  // flags as "in the future", so the draft body is sent without them.
  const { sources: _sources, ...draftBody } = input.draft
  return {
    task: "verify",
    system: VERIFY_SYSTEM,
    user: renderPrompt(template, {
      today: input.today,
      renderReference: renderReferenceText(),
      draft: JSON.stringify(draftBody, null, 2),
      support: JSON.stringify(input.support, null, 2),
      sources: input.sources.map((note) => `- ${note.url} (${note.class})`).join("\n"),
      excerpts: input.excerpts
        .map((excerpt) => {
          // Show the windows around the facts being checked. A page with no
          // support fact falls back to deadline-first packing, not the head.
          const quotes = input.support
            .filter((fact) => fact.sourceUrl === excerpt.finalUrl)
            .map((fact) => fact.quote)
          const text =
            quotes.length > 0
              ? buildVerifierExcerpt(excerpt.text, quotes, EXCERPT_LIMIT, 1_000)
              : packText(excerpt.text, EXCERPT_LIMIT).text
          return `--- ${excerpt.finalUrl} ---\n${text}`
        })
        .join("\n\n"),
    }),
    temperature: 0,
    maxOutputTokens: 4096,
    responseSchema: VERIFY_RESPONSE_SCHEMA,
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

type CoercedFix = { ok: true; value: unknown } | { ok: false }

const DROP: CoercedFix = { ok: false }

function textFix(value: unknown): CoercedFix {
  if (value === null) return { ok: true, value: null }
  const text = normalizeText(value)
  return text === null ? DROP : { ok: true, value: text }
}

function numberFix(value: unknown): CoercedFix {
  if (value === null) return { ok: true, value: null }
  const parsed = normalizeNumber(value)
  return parsed === null ? DROP : { ok: true, value: parsed }
}

function dateFix(value: unknown): CoercedFix {
  if (value === null) return { ok: true, value: null }
  const parsed = normalizeDate(value)
  return parsed === null ? DROP : { ok: true, value: parsed }
}

function listFix(value: unknown, normalize: (input: unknown) => unknown): CoercedFix {
  if (value === null) return { ok: true, value: [] }
  if (!Array.isArray(value)) return DROP
  return { ok: true, value: normalize(value) }
}

/**
 * The verifier answers in prose-shaped JSON, so a fix can be the right fact in
 * the wrong type ("8-18 years", "15 November 2026", a null boolean). Coerce it
 * onto the draft's type; when that is impossible, drop the fix so the field
 * stays flagged instead of publishing a malformed value.
 */
export function coerceFix(path: string, value: unknown): CoercedFix {
  if (path === "fundedLevels" || path === "applicantStages") {
    return listFix(value, (input) =>
      normalizeLevels((input as unknown[]).filter((entry): entry is string => typeof entry === "string")),
    )
  }
  if (
    path === "fields" ||
    path === "eligibility.nationalities" ||
    path === "eligibility.other" ||
    path === "funding.otherBenefits" ||
    path === "guide.steps" ||
    path === "guide.documents" ||
    path === "guide.tips" ||
    path === "guide.timeline"
  ) {
    return listFix(value, normalizeTextList)
  }
  if (/^cycles\[\d+\]\.dates\.(opens|deadline|resultsDate|studyStart)$/.test(path)) {
    return dateFix(value)
  }
  if (/^cycles\[\d+\]\.apply\.url$/.test(path)) {
    if (value === null) return { ok: true, value: null }
    const url = normalizeApplyUrl(value)
    return url === null ? DROP : { ok: true, value: url }
  }
  if (/^cycles\[\d+\]\.apply\.(portalName|fee)$/.test(path)) return textFix(value)
  if (/^cycles\[\d+\]\.label$/.test(path)) return textFix(value)
  if (/^cycles\[\d+\]\.status$/.test(path)) {
    const status = normalizeText(value)
    return status === "open" || status === "upcoming" || status === "closed"
      ? { ok: true, value: status }
      : DROP
  }

  if (path === "eligibility.ageMax" || path === "eligibility.experienceYears") {
    return numberFix(value)
  }
  if (path === "eligibility.minDegree") {
    if (value === null) return { ok: true, value: null }
    const level = normalizeLevel(typeof value === "string" ? value : null)
    return level === null ? DROP : { ok: true, value: level }
  }
  if (path === "eligibility.minMarks" || path === "eligibility.englishTest") return textFix(value)

  if (path === "funding.type") {
    // A cleared funding type is "unknown", not a reason to keep the old claim.
    const type = normalizeText(value)
    return type === null ? { ok: true, value: "unknown" } : { ok: true, value: normalizeFundingType(type) }
  }
  if (path === "funding.tuitionCovered") {
    if (value === null) return { ok: true, value: null }
    const flag = normalizeBoolean(value)
    return flag === null ? DROP : { ok: true, value: flag }
  }
  if (path === "funding.monthlyStipend") return numberFix(value)
  if (path === "funding.currency") return textFix(value)

  if (path === "title" || path === "provider" || path === "country") return textFix(value)
  if (path === "providerType") {
    const type = normalizeText(value)
    return type === "gov" || type === "university" || type === "foundation" || type === "org"
      ? { ok: true, value: type }
      : DROP
  }
  return DROP
}

const MONTH_NAMES = [
  "january",
  "february",
  "march",
  "april",
  "may",
  "june",
  "july",
  "august",
  "september",
  "october",
  "november",
  "december",
]

const ROMAN = ["i", "ii", "iii", "iv", "v", "vi", "vii", "viii", "ix", "x", "xi", "xii"]

function boundedIncludes(haystack: string, needle: string): boolean {
  if (!needle) return false
  let at = haystack.indexOf(needle)
  while (at !== -1) {
    const before = haystack[at - 1]
    const after = haystack[at + needle.length]
    const letter = /[\p{L}\p{N}]/u
    if ((before === undefined || !letter.test(before)) && (after === undefined || !letter.test(after))) {
      return true
    }
    at = haystack.indexOf(needle, at + 1)
  }
  return false
}

/** A date is day, month and year in any form the page may print it. */
function dateAppearsIn(iso: string, evidence: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso)
  if (!match) return quoteAppearsIn(iso, evidence)

  const year = match[1]!
  const month = Number(match[2])
  const day = Number(match[3])
  const monthName = MONTH_NAMES[month - 1]
  if (!monthName) return false

  const dd = String(day).padStart(2, "0")
  const mm = String(month).padStart(2, "0")
  const short = monthName === "september" ? "sept" : monthName.slice(0, 3)
  const forms = [
    `${day} ${monthName} ${year}`,
    `${day} ${monthName}, ${year}`,
    `${monthName} ${day} ${year}`,
    `${monthName} ${day}, ${year}`,
    `${day} ${short} ${year}`,
    `${day} ${short}, ${year}`,
    `${dd}/${mm}/${year}`,
    `${dd}/${mm}/${year.slice(2)}`,
    `${dd}-${mm}-${year}`,
    `${dd}.${mm}.${year}`,
    `${year}-${mm}-${dd}`,
    `${day}/${month}/${year}`,
    `${day}-${month}-${year}`,
  ]

  // Page text often writes "15th January 2027"; fold the ordinal away before
  // comparing, and require digit/slash boundaries so 1/1/2027 cannot match
  // inside 11/1/2027.
  const text = matchText(evidence).replace(/(\d{1,2})(?:st|nd|rd|th)\b/g, "$1")
  return forms.some((form) => {
    const needle = matchText(form)
    let at = text.indexOf(needle)
    while (at !== -1) {
      const before = text[at - 1]
      const after = text[at + needle.length]
      const edge = (char: string | undefined) => char !== undefined && /[\d/]/.test(char)
      if (!edge(before) && !edge(after)) return true
      at = text.indexOf(needle, at + needle.length)
    }
    return false
  })
}

function numberAppearsIn(value: number, evidence: string): boolean {
  const text = matchText(evidence)
  const forms = new Set<string>([String(value)])
  if (Number.isInteger(value)) {
    forms.add(value.toLocaleString("en-US"))
    forms.add(value.toLocaleString("en-IN"))
  }
  for (const form of forms) {
    const needle = matchText(form)
    // Require digit boundaries: a stipend of 30,000 must not match 130,000.
    let at = text.indexOf(needle)
    while (at !== -1) {
      const before = text[at - 1]
      const after = text[at + needle.length]
      const digit = (char: string | undefined) => char !== undefined && /\d/.test(char)
      if (!digit(before) && !digit(after)) return true
      at = text.indexOf(needle, at + needle.length)
    }
  }
  return false
}

/** Text facts may differ by an ampersand, a hyphen or sentence punctuation. */
function textAppearsIn(value: string, evidence: string): boolean {
  if (quoteAppearsIn(value, evidence)) return true
  const expanded = value.replace(/&/g, " and ")
  if (expanded !== value && quoteAppearsIn(expanded, evidence)) return true
  const amped = value.replace(/\band\b/gi, "&")
  if (amped !== value && quoteAppearsIn(amped, evidence)) return true
  return false
}

function bareUrl(value: string): string {
  return normalizeUrl(value)
    .replace(/^https?:\/\//i, "")
    .replace(/^www\./i, "")
    .replace(/\/+$/, "")
    .toLowerCase()
}

/**
 * An apply URL is supported when the page text prints it, or when it is on the
 * same official site as a page the session read. Page text carries no hrefs,
 * so an external portal link the verifier invented cannot be confirmed and is
 * rejected; the draft keeps its original value.
 */
function urlAppearsIn(url: string, evidence: FixEvidence): boolean {
  const needle = bareUrl(url)
  if (!needle) return false
  const text = matchText(evidence.text)
  if (text.includes(matchText(needle))) return true

  let target: URL
  try {
    target = new URL(url)
  } catch {
    return false
  }
  const host = target.hostname.replace(/^www\./i, "").toLowerCase()
  for (const page of evidence.pages) {
    let pageHost: string
    try {
      pageHost = new URL(page.finalUrl).hostname.replace(/^www\./i, "").toLowerCase()
    } catch {
      continue
    }
    // Same official site: the verifier read a page on this domain, so a link
    // on a subdomain or the parent domain is attributable. The exact path is
    // not visible in page text (no hrefs are stored), so it cannot be checked.
    if (host === pageHost || host.endsWith(`.${pageHost}`) || pageHost.endsWith(`.${host}`)) {
      return true
    }
  }
  return false
}

/** Level slugs become the words a page actually uses ("grade-6" -> Class VI). */
function levelTerms(level: string): string[] {
  const terms = [level.replace(/-/g, " ")]
  const grade = /^grade-(\d{1,2})$/.exec(level)
  const n = grade ? Number(grade[1]) : null
  if (n !== null) {
    terms.push(`class ${n}`, `grade ${n}`)
    const roman = ROMAN[n - 1]
    if (roman) terms.push(`class ${roman}`, `grade ${roman}`)
    if (n <= 5) terms.push("primary")
    else if (n <= 8) terms.push("middle school")
    else if (n === 9 || n === 10) terms.push("matric", "matriculation", "secondary")
    else if (n === 11 || n === 12) terms.push("intermediate", "hssc", "fsc")
  }
  if (level === "matric") {
    terms.push("class 9", "class 10", "class ix", "class x", "ssc", "matriculation")
  }
  if (level === "intermediate") {
    terms.push("class 11", "class 12", "class xi", "class xii", "hssc", "fsc", "f.sc")
  }
  if (level === "bachelor") terms.push("undergraduate", "bs", "bsc", "ba")
  if (level === "master") terms.push("masters", "ms", "msc", "ma")
  if (level === "mphil") terms.push("m phil", "m.phil")
  if (level === "phd") terms.push("ph.d", "doctorate", "doctoral")
  return [...new Set(terms)]
}

function listEntryAppearsIn(entry: unknown, path: string, evidence: string): boolean {
  if (typeof entry !== "string") return false
  const terms = path === "fundedLevels" || path === "applicantStages" ? levelTerms(entry) : [entry]
  return terms.some((term) => {
    const needle = matchText(term)
    if (!needle) return false
    // Short tokens such as "BS" or "PK" must not match inside a word.
    return needle.length <= 3 ? boundedIncludes(matchText(evidence), needle) : textAppearsIn(term, evidence)
  })
}

interface FixEvidence {
  text: string
  pages: Observation[]
}

/**
 * A verifier fix may only enter the draft when the page supports it. Clearing
 * a claim (null, an empty list, "unknown") is always allowed: it removes a
 * fact rather than adding one. Cycle fields are checked against the support
 * facts for that exact field so a value copied from another cycle cannot pass.
 */
function fixSupported(path: string, raw: unknown, evidence: FixEvidence): boolean {
  const coerced = coerceFix(path, raw)
  if (!coerced.ok) return false
  const value = coerced.value

  if (value === null) return true
  if (Array.isArray(value)) {
    if (value.length === 0) return true
    // Eligibility lists decide "Likely eligible", so each entry needs a word
    // on the page. Other lists are prose the draft owns; leave them as-is.
    if (path !== "fundedLevels" && path !== "applicantStages") return true
    return value.every((entry) => listEntryAppearsIn(entry, path, evidence.text))
  }
  if (typeof value === "boolean") {
    // Tuition coverage is derived, but a boolean fix still needs a tuition
    // sentence behind it; otherwise a guess could become a published claim.
    if (path === "funding.tuitionCovered") {
      return /\btuition\b|\bfees?\b/i.test(evidence.text)
    }
    return true
  }

  if (typeof value === "number") return numberAppearsIn(value, evidence.text)
  if (typeof value !== "string") return false
  if (/^cycles\[\d+\]\.dates\./.test(path)) return dateAppearsIn(value, evidence.text)
  if (/^cycles\[\d+\]\.apply\.url$/.test(path)) return urlAppearsIn(value, evidence)
  if (value === "unknown") return true
  return textAppearsIn(value, evidence.text)
}

export interface FixGateResult {
  /** Fixes that survive the page-evidence check. */
  fixes: Record<string, unknown>
  /** Paths whose fix was rejected, for the run report. */
  rejected: string[]
}

/** Keep only verifier fixes whose value can be found on a page it read. */
export function supportedVerifierFixes(
  fixes: Record<string, unknown>,
  excerpts: Observation[],
  support?: SupportFact[],
): FixGateResult {
  const evidence: FixEvidence = {
    text: excerpts.map((excerpt) => excerpt.text).join("\n"),
    pages: excerpts,
  }
  // Quote(s) recorded for each draft field. A cycle date fix is checked
  // against its own cycle's support, not every page the session read.
  const supportByField = new Map<string, string>()
  for (const fact of support ?? []) {
    const existing = supportByField.get(fact.field)
    supportByField.set(fact.field, existing ? `${existing}\n${fact.quote}` : fact.quote)
  }
  const kept: Record<string, unknown> = {}
  const rejected: string[] = []
  for (const [path, raw] of Object.entries(fixes)) {
    const scopedField =
      support !== undefined &&
      (/^cycles\[\d+\]\./.test(path) || path === "funding.tuitionCovered")
    const quote = scopedField ? supportByField.get(path) : undefined
    // A scoped field with no support quote has no evidence for this exact
    // cycle/field. Clearing a value still passes; adding a value does not.
    const fieldEvidence: FixEvidence =
      scopedField && quote === undefined
        ? { text: "", pages: [] }
        : quote !== undefined
          ? { ...evidence, text: quote }
          : evidence
    if (fixSupported(path, raw, fieldEvidence)) kept[path] = raw
    else rejected.push(path)
  }
  return { fixes: kept, rejected }
}

/** Apply verifier fixes for paths that exist in the draft. */
export function applyVerifierFixes(
  draft: ProgramDraft,
  fixes: Record<string, unknown>,
): ProgramDraft {
  const next = structuredClone(draft)
  for (const [path, value] of Object.entries(fixes)) {
    const coerced = coerceFix(path, value)
    if (!coerced.ok) continue
    const current = readPath(next, path)
    if (current === undefined) continue
    const fixed = coerced.value
    if (fixed === null) {
      // A fix may clear a scalar, but it must never break the draft shape:
      // an array becomes empty, and an object (a cycle) is kept as it is.
      if (Array.isArray(current)) {
        writePath(next, path, [])
        continue
      }
      if (current !== null && typeof current === "object") continue
    }
    writePath(next, path, fixed)
  }
  return next
}

function hasFixValue(value: unknown): boolean {
  if (value === null || value === undefined) return false
  if (Array.isArray(value)) return value.length > 0
  if (typeof value === "string") return value.trim().length > 0
  return true
}

/** Every non-null field, minus flagged fields, plus usable fixed fields. */
export function computePassedFields(
  draft: ProgramDraft,
  problems: VerifyProblem[],
  fixes: Record<string, unknown>,
): string[] {
  const flagged = new Set(problems.map((problem) => problem.field))
  const passed = structuredFields(draft).filter((field) => !flagged.has(field))
  for (const [field, raw] of Object.entries(fixes)) {
    const coerced = coerceFix(field, raw)
    if (!coerced.ok || !hasFixValue(coerced.value)) continue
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
  /** Null when a direct scraper produced the draft, so no AI research ran. */
  researchProvider: ProviderId | null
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
    today: deps.today,
  })

  // Verification is a check against page text. With no page read there is
  // nothing to check, so no field can pass.
  if (deps.excerpts.length === 0) {
    return {
      ok: false,
      problems: [],
      fixes: {},
      passedFields: [],
      provider: deps.researchProvider ?? "gemini",
      keyLabel: null,
      warning: "no excerpts",
      independent: false,
      turns: 0,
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
      provider: deps.researchProvider ?? "gemini",
      keyLabel: null,
      independent: false,
      turns: 0,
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
    deps.researchProvider !== null && provider === deps.researchProvider
      ? "same-provider-key"
      : null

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
      independent: false,
      turns: 0,
    }
  }

  const gated = supportedVerifierFixes(answer.fixes, deps.excerpts, deps.support)
  draft = applyVerifierFixes(draft, gated.fixes)

  if (!answer.ok && answer.problems.length > 0 && deps.repair) {
    const repaired = await deps.repair(answer.problems)
    if (repaired) draft = repaired
  }

  return {
    ok: answer.ok && answer.problems.length === 0,
    problems: answer.problems,
    fixes: gated.fixes,
    passedFields: computePassedFields(draft, answer.problems, gated.fixes),
    provider,
    keyLabel: response.keyLabel ?? null,
    warning,
    independent: deps.researchProvider === null || provider !== deps.researchProvider,
    turns: 1,
  }
}