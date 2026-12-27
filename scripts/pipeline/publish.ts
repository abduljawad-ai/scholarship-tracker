// Merge extracted facts into published program data and write it atomically.
// There is no trust score and no per-fact evidence: the program carries one
// page-level source list, and a missing value stays missing.
import { mkdirSync, renameSync, writeFileSync } from "node:fs"
import path from "node:path"
import { statusForCycle } from "../../src/lib/cycle-status"
import { cleanCycles, cleanGuideList } from "./clean"
import { coerceDetailBlocks } from "../../src/lib/details"
import {
  MIDDLE_GRADES,
  PRIMARY_GRADES,
  SCHOOL_GRADES,
  type FundingType,
  type StudyLevel,
} from "../../src/lib/constants"
import {
  parseProgram,
  type Cycle,
  type DetailBlock,
  type Program,
  type ProgramSource,
} from "../../src/lib/schema"
import type { ExtractedCycle, Extraction, SourceConfig } from "./types"
import type { PipelineConfig } from "./types"

export interface MergeOptions {
  today: string
  now: Date
}

const DATE_ONLY_FIELDS = ["opens", "resultsDate", "studyStart"] as const

/** A stable cycle id: the first year in the label, else the fallback date year. */
export function cycleIdFromLabel(label: string | null, fallbackDate: string | null): string {
  const year = label === null ? null : /(?:19|20)\d{2}/.exec(label)?.[0]
  if (year) return year

  const fallbackYear = fallbackDate?.match(/^(\d{4})-/)?.[1]
  if (fallbackYear) return fallbackYear

  const slug = (label ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
  return slug || "current"
}

/**
 * Add every page the robot read to the program's source list, deduped by URL.
 * An existing page keeps its title and takes the newest `lastVerified`.
 */
export function refreshProgramSources(
  existing: ProgramSource[],
  sources: Array<string | { url: string; title?: string | null }>,
  today: string,
): ProgramSource[] {
  const next = existing.map((entry) => ({ ...entry }))
  for (const source of sources) {
    const url = typeof source === "string" ? source : source.url
    if (!url.startsWith("https://")) continue
    const title = typeof source === "string" ? null : (source.title ?? null)
    const match = next.find((entry) => entry.url === url)
    if (match) {
      if (today > match.lastVerified) match.lastVerified = today
      // A stored page that was recorded before titles were captured gains one
      // on the next verified read.
      if (match.title === null && title !== null) match.title = title
    } else {
      next.push({ url, title, lastVerified: today })
    }
  }
  return next
}

function statusFor(
  dates: Cycle["dates"],
  today: string,
  fallback: Cycle["status"],
): Cycle["status"] {
  return statusForCycle({ dates, status: fallback }, today)
}

function mergeExistingCycle(
  existing: Cycle,
  extracted: ExtractedCycle,
  options: MergeOptions,
): Cycle {
  const dates = { ...existing.dates }
  for (const field of DATE_ONLY_FIELDS) {
    if (extracted.dates[field] !== null) dates[field] = extracted.dates[field]
  }
  if (extracted.dates.deadline !== null) dates.deadline = extracted.dates.deadline

  const apply = { ...existing.apply }
  if (extracted.apply.url !== null) {
    apply.url = extracted.apply.url
    if (extracted.apply.portalName !== null) apply.portalName = extracted.apply.portalName
    if (extracted.apply.fee !== null) apply.fee = extracted.apply.fee
  }

  return {
    ...existing,
    dates,
    status: statusFor(dates, options.today, extracted.status ?? existing.status),
    apply,
  }
}

function createCycle(
  cycleId: string,
  extracted: ExtractedCycle,
  options: MergeOptions,
): Cycle {
  const dates: Cycle["dates"] = {
    opens: extracted.dates.opens,
    deadline: extracted.dates.deadline,
    resultsDate: extracted.dates.resultsDate,
    studyStart: extracted.dates.studyStart,
  }

  return {
    cycleId,
    label:
      extracted.label ??
      (cycleId === "current" ? "Current cycle" : `${cycleId} application cycle`),
    dates,
    status: statusFor(dates, options.today, extracted.status ?? "upcoming"),
    apply: {
      url: extracted.apply.url,
      portalName: extracted.apply.url === null ? null : extracted.apply.portalName,
      fee: extracted.apply.url === null ? null : extracted.apply.fee,
    },
  }
}

/**
 * Merge one extraction into one program. Existing cycles keep their identity,
 * order, and `firstSeen`; new cycles are appended.
 */
export function mergeExtraction(
  program: Program,
  extraction: Extraction,
  source: SourceConfig,
  options: MergeOptions,
): Program {
  const cycles = program.cycles.map((cycle) => ({ ...cycle }))

  for (const extracted of extraction.cycles) {
    const cycleId = cycleIdFromLabel(
      extracted.label,
      extracted.dates.deadline ?? extracted.dates.opens,
    )
    const index = cycles.findIndex((cycle) => cycle.cycleId === cycleId)
    if (index >= 0) {
      cycles[index] = mergeExistingCycle(cycles[index]!, extracted, options)
    } else {
      cycles.push(createCycle(cycleId, extracted, options))
    }
  }

  return {
    ...program,
    guide:
      extraction.guide !== null
        ? {
            steps: cleanGuideList("steps", extraction.guide.steps),
            documents: cleanGuideList("documents", extraction.guide.documents),
            tips: cleanGuideList("tips", extraction.guide.tips),
            timeline: cleanGuideList("timeline", extraction.guide.timeline),
          }
        : program.guide,
    details: extraction.details ?? program.details,
    sources: refreshProgramSources(program.sources, source.pageUrls, options.today),
    // A refresh may not mention every stored cycle. Re-derive the statuses of
    // the cycles it did not touch too, so a passed deadline closes them.
    cycles: cleanCycles(cycles, options.today),
    lastUpdated: options.now.toISOString(),
  }
}

export interface NewProgramInput {
  programId: string
  title: string
  provider: string
  providerType: Program["providerType"]
  country: string
  officialUrl: string
  extraction: Extraction
  source: SourceConfig
  today: string
  now: Date
}

/**
 * Build a new program from an official page the robot discovered itself.
 * Fields the extraction cannot support stay empty or `unknown`; they are never
 * guessed.
 */
export function createProgramFromExtraction(input: NewProgramInput): Program {
  const options: MergeOptions = {
    today: input.today,
    now: input.now,
  }

  const used = new Set<string>()
  const cycles: Cycle[] = input.extraction.cycles.map((extracted) => {
    const base = cycleIdFromLabel(
      extracted.label,
      extracted.dates.deadline ?? extracted.dates.opens,
    )
    let cycleId = base
    let suffix = 2
    while (used.has(cycleId)) {
      cycleId = `${base}-${suffix}`
      suffix += 1
    }
    used.add(cycleId)
    return createCycle(cycleId, extracted, options)
  })

  if (cycles.length === 0) {
    throw new Error("Cannot create a program without at least one cycle")
  }

  const guide =
    input.extraction.guide !== null
      ? {
          steps: [...input.extraction.guide.steps],
          documents: [...input.extraction.guide.documents],
          tips: [...input.extraction.guide.tips],
          timeline: [...input.extraction.guide.timeline],
        }
      : { steps: [], documents: [], tips: [], timeline: [] }

  return {
    programId: input.programId,
    title: input.title,
    provider: input.provider,
    providerType: input.providerType,
    country: input.country,
    officialUrl: input.officialUrl,
    fundedLevels: [],
    applicantStages: [],
    fields: [],
    eligibility: {
      nationalities: [],
      ageMax: null,
      minDegree: null,
      minMarks: null,
      englishTest: null,
      experienceYears: null,
      other: [],
    },
    funding: {
      type: "unknown",
      tuitionCovered: null,
      monthlyStipend: null,
      currency: null,
      otherBenefits: [],
    },
    guide,
    details: input.extraction.details,
    cycles,
    sources: refreshProgramSources([], input.source.pageUrls, input.today),
    verification: "verified",
    grades: [],
    firstSeen: input.now.toISOString(),
    lastUpdated: input.now.toISOString(),
  }
}

import type { ProgramDraft, SourceNote } from "./agent/types"

// Models use their own vocabulary for study levels and funding. Map the
// common synonyms onto the published enums; an unknown value is dropped
// rather than guessed, because a wrong level is worse than a missing one.
//
// School grades are individual levels (grade-1 ... grade-8). A range word
// expands to every grade it covers, so a "primary school" award can still be
// found when a parent filters for Grade 2.
function gradeAliases(): Record<string, readonly StudyLevel[]> {
  const roman = ["i", "ii", "iii", "iv", "v", "vi", "vii", "viii"]
  const ordinal = ["1st", "2nd", "3rd", "4th", "5th", "6th", "7th", "8th"]
  const aliases: Record<string, readonly StudyLevel[]> = {}
  for (let grade = 1; grade <= 8; grade += 1) {
    const level = `grade-${grade}` as StudyLevel
    for (const key of [
      `grade-${grade}`,
      `class-${grade}`,
      `${ordinal[grade - 1]}-grade`,
      `${ordinal[grade - 1]}-class`,
      `grade-${roman[grade - 1]}`,
      `class-${roman[grade - 1]}`,
    ]) {
      aliases[key] = [level]
    }
  }
  return aliases
}

const LEVEL_ALIASES: Record<string, readonly StudyLevel[]> = {
  ...gradeAliases(),
  primary: PRIMARY_GRADES,
  "primary-school": PRIMARY_GRADES,
  elementary: PRIMARY_GRADES,
  "middle-school": MIDDLE_GRADES,
  middle: MIDDLE_GRADES,
  school: SCHOOL_GRADES,
  "school-level": SCHOOL_GRADES,
  matric: ["matric"],
  matriculation: ["matric"],
  "matriculation-level": ["matric"],
  "class-9": ["matric"],
  "class-10": ["matric"],
  "class-ix": ["matric"],
  "class-x": ["matric"],
  "grade-9": ["matric"],
  "grade-10": ["matric"],
  "grade-ix": ["matric"],
  "grade-x": ["matric"],
  secondary: ["matric"],
  "secondary-school": ["matric"],
  "high-school": ["matric"],
  intermediate: ["intermediate"],
  "intermediate-level": ["intermediate"],
  fsc: ["intermediate"],
  "f-sc": ["intermediate"],
  fa: ["intermediate"],
  hssc: ["intermediate"],
  "higher-secondary": ["intermediate"],
  "a-level": ["intermediate"],
  "a-levels": ["intermediate"],
  "grade-11": ["intermediate"],
  "grade-12": ["intermediate"],
  "grade-xi": ["intermediate"],
  "grade-xii": ["intermediate"],
  "class-11": ["intermediate"],
  "class-12": ["intermediate"],
  "class-xi": ["intermediate"],
  "class-xii": ["intermediate"],
  "twelfth-grade": ["intermediate"],
  bachelor: ["bachelor"],
  bachelors: ["bachelor"],
  "bachelor-s": ["bachelor"],
  "bachelor-degree": ["bachelor"],
  "bachelors-degree": ["bachelor"],
  "bachelor-s-degree": ["bachelor"],
  "undergraduate-degree": ["bachelor"],
  undergraduate: ["bachelor"],
  undergrad: ["bachelor"],
  bs: ["bachelor"],
  bsc: ["bachelor"],
  ba: ["bachelor"],
  bcom: ["bachelor"],
  llb: ["bachelor"],
  master: ["master"],
  masters: ["master"],
  "master-s": ["master"],
  "master-degree": ["master"],
  "masters-degree": ["master"],
  "master-s-degree": ["master"],
  "postgraduate-degree": ["master"],
  postgraduate: ["master"],
  graduate: ["master"],
  ms: ["master"],
  msc: ["master"],
  mphil: ["master"],
  mba: ["master"],
  phd: ["phd"],
  "phd-degree": ["phd"],
  doctorate: ["phd"],
  doctoral: ["phd"],
  "doctorate-degree": ["phd"],
  "doctoral-degree": ["phd"],
  dphil: ["phd"],
  "doctor-of-philosophy": ["phd"],
}

const FUNDING_ALIASES: Record<string, FundingType> = {
  "fully-funded": "fully-funded",
  "fully-funded-scholarship": "fully-funded",
  fullyfunded: "fully-funded",
  "full-funding": "fully-funded",
  "full-ride": "fully-funded",
  full: "fully-funded",
  stipend: "stipend",
  "monthly-stipend": "stipend",
  allowance: "stipend",
  tuition: "tuition",
  "tuition-only": "tuition",
  "tuition-fee": "tuition",
  "tuition-fees": "tuition",
  "fee-waiver": "tuition",
  "tuition-waiver": "tuition",
  partial: "partial",
  "partially-funded": "partial",
  unknown: "unknown",
}

function levelKey(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
}

/**
 * Models often write the degree as a phrase ("Bachelor's degree in
 * engineering"). After the exact aliases miss, match the degree head so a
 * verified fact is not lost to punctuation or a trailing subject.
 */
function levelFromKey(key: string): readonly StudyLevel[] | undefined {
  const exact = LEVEL_ALIASES[key]
  if (exact) return exact
  if (key.startsWith("bachelor") || key.startsWith("undergraduate")) return ["bachelor"]
  if (key.startsWith("master") || key.startsWith("postgraduate") || key.startsWith("graduate")) {
    return ["master"]
  }
  if (key.startsWith("phd") || key.startsWith("doctor") || key.startsWith("dphil")) return ["phd"]
  if (
    key.startsWith("intermediate") ||
    key.startsWith("higher-secondary") ||
    key.startsWith("hssc") ||
    key.startsWith("fsc") ||
    key.startsWith("f-sc")
  ) {
    return ["intermediate"]
  }
  if (key.startsWith("matric") || key.startsWith("ssc") || key.startsWith("secondary")) {
    return ["matric"]
  }
  return undefined
}

/** Map model level names onto the published enum; drop what is not a level. */
export function normalizeLevels(values: readonly string[]): StudyLevel[] {
  const levels: StudyLevel[] = []
  for (const value of values) {
    const mapped = levelFromKey(levelKey(value))
    if (mapped === undefined) continue
    for (const level of mapped) {
      if (!levels.includes(level)) levels.push(level)
    }
  }
  return levels
}

export function normalizeLevel(value: string | null): StudyLevel | null {
  if (value === null) return null
  return levelFromKey(levelKey(value))?.[0] ?? null
}

export function normalizeFundingType(value: string | null): FundingType {
  if (value === null) return "unknown"
  return FUNDING_ALIASES[levelKey(value)] ?? "unknown"
}

const MONTHS: Record<string, number> = {
  january: 1,
  february: 2,
  march: 3,
  april: 4,
  may: 5,
  june: 6,
  july: 7,
  august: 8,
  september: 9,
  october: 10,
  november: 11,
  december: 12,
}

function isoDate(year: number, month: number, day: number): string | null {
  const date = new Date(Date.UTC(year, month - 1, day))
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null
  }
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`
}

/**
 * Accept only dates whose meaning is unambiguous: ISO, ISO datetime, or a day
 * plus a written month. "15/11/2026" is dropped rather than guessed, because a
 * wrong deadline is worse than a missing one.
 */
export function normalizeDate(value: unknown): string | null {
  if (typeof value !== "string") return null
  const text = value.trim()
  const iso = /^(\d{4})-(\d{2})-(\d{2})(?:T|$)/.exec(text)
  if (iso) return isoDate(Number(iso[1]), Number(iso[2]), Number(iso[3]))

  const dayFirst = /^(\d{1,2})\s+([A-Za-z]+),?\s+(\d{4})$/.exec(text)
  if (dayFirst) {
    const month = MONTHS[dayFirst[2]!.toLowerCase()]
    if (month !== undefined) return isoDate(Number(dayFirst[3]), month, Number(dayFirst[1]))
  }

  const monthFirst = /^([A-Za-z]+)\s+(\d{1,2}),?\s+(\d{4})$/.exec(text)
  if (monthFirst) {
    const month = MONTHS[monthFirst[1]!.toLowerCase()]
    if (month !== undefined) return isoDate(Number(monthFirst[3]), month, Number(monthFirst[2]))
  }
  return null
}

/** A single number, or null. A range ("8-18 years") is never collapsed. */
export function normalizeNumber(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null
  if (typeof value !== "string") return null
  const matches = value.replace(/,/g, "").match(/-?\d+(?:\.\d+)?/g)
  if (!matches || matches.length !== 1) return null
  const parsed = Number(matches[0])
  return Number.isFinite(parsed) ? parsed : null
}

export function normalizeBoolean(value: unknown): boolean | null {
  if (typeof value === "boolean") return value
  if (value === "true") return true
  if (value === "false") return false
  return null
}

export function normalizeText(value: unknown): string | null {
  if (typeof value !== "string") return null
  const text = value.trim()
  return text === "" ? null : text
}

export function normalizeTextList(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value
    .map((entry) => (typeof entry === "string" ? entry.trim() : ""))
    .filter((entry) => entry.length > 0)
}

/** Normalise any detail block into the published shape; drop forbidden/malformed blocks. */
export function normalizeDetails(value: unknown): DetailBlock[] | undefined {
  const kept = coerceDetailBlocks(value)
  return kept.length > 0 ? kept : undefined
}

/** Only https apply links are published; anything else stays unlinked. */
export function normalizeApplyUrl(value: unknown): string | null {
  const text = normalizeText(value)
  if (text === null || !/^https:\/\//.test(text)) return null
  return text
}

export interface PublishDraftInput {
  seed: import("./agent/types").ResearchSeed
  draft: ProgramDraft
  passedFields: string[]
  sources: SourceNote[]
  existing: Program | null
  config: PipelineConfig
  today: string
  now: Date
  /** "verified" (default) or "unverified" for a source-backed reported listing. */
  verification?: Program["verification"]
}

/**
 * Turn a verified draft into a Program. Existing cycles keep their identity;
 * new cycles are appended. Only passed fields survive — everything else stays
 * null/empty, never guessed.
 */
export function publishDraft(input: PublishDraftInput): Program {
  const { draft, existing, today, now } = input
  const draftSources = draft.sources
  const passed = new Set(input.passedFields)

  // Only the fields the verifier passed may replace published values. A
  // flagged field keeps the existing value (or stays empty), never the draft.
  // Exception: an unverified listing has no verified facts by definition, so it
  // keeps what the research reported (under the unverified badge) rather than
  // publishing an empty card. A missing value still reads "Not listed".
  const keep = (field: string): boolean =>
    input.verification === "unverified" || passed.has(field)

  const cycleDateFields = ["opens", "deadline", "resultsDate", "studyStart"] as const
  // A draft cycle is worth keeping only when at least one of its facts passed
  // the verifier. A model that adds a placeholder "General" cycle must not
  // publish an empty cycle card beside the real ones.
  const cycleKept = (index: number): boolean =>
    keep(`cycles[${index}].label`) ||
    keep(`cycles[${index}].apply.url`) ||
    cycleDateFields.some((field) => keep(`cycles[${index}].dates.${field}`))

  const keptCycles = draft.cycles
    .map((cycle, index) => ({ cycle, index }))
    .filter(({ index }) => cycleKept(index))
  // When no draft cycle passed, an existing program keeps its stored cycles.
  // A new program still needs one cycle to be a listing, so keep the first.
  const cycleEntries =
    keptCycles.length > 0
      ? keptCycles
      : existing
        ? []
        : draft.cycles.slice(0, 1).map((cycle, index) => ({ cycle, index }))

  // A draft URL that the verifier rejected must clear the stored URL, not be
  // silently replaced by it. Only a draft that stated no URL keeps history.
  const rejectedApplyUrls = new Set<string>()

  const cycles: Cycle[] = cycleEntries.map(({ cycle, index }) => {
    const keepDate = (field: "opens" | "deadline" | "resultsDate" | "studyStart") =>
      keep(`cycles[${index}].dates.${field}`) ? normalizeDate(cycle.dates[field]) : null
    const keepApply = keep(`cycles[${index}].apply.url`)
    const dates = {
      opens: keepDate("opens"),
      deadline: keepDate("deadline"),
      resultsDate: keepDate("resultsDate"),
      studyStart: keepDate("studyStart"),
    }
    const cycleId = cycleIdFromLabel(normalizeText(cycle.label), dates.deadline ?? dates.opens)
    if (cycle.apply.url !== null && !keepApply) rejectedApplyUrls.add(cycleId)
    return {
      cycleId,
      // A cycle needs a readable label; an empty string fails the schema and
      // loses the whole program, so fall back to the cycle identity.
      label:
        normalizeText(cycle.label) ??
        (cycleId === "current" ? "Current cycle" : `${cycleId} application cycle`),
      dates,
      status: statusFor(dates, today, cycle.status ?? "upcoming"),
      apply: {
        url: keepApply ? normalizeApplyUrl(cycle.apply.url) : null,
        portalName: keepApply ? normalizeText(cycle.apply.portalName) : null,
        fee: keepApply ? normalizeText(cycle.apply.fee) : null,
      },
    }
  })

  if (cycles.length === 0 && !existing) {
    throw new Error("Cannot publish a program without at least one cycle")
  }

  const base: Program = existing ?? {
    programId:
      input.seed.programId ??
      (input.seed.sourceId ? slugFor(input.seed.sourceId) : slugFor(input.seed.title)),
    title: draft.title,
    provider: draft.provider,
    // A new program with no stated provider type is classified as a generic
    // organisation rather than guessing "government" or "university".
    providerType: draft.providerType ?? "org",
    country: draft.country || "Not confirmed",
    officialUrl: input.seed.officialUrl,
    fundedLevels: [],
    applicantStages: [],
    fields: [],
    eligibility: {
      nationalities: [],
      ageMax: null,
      minDegree: null,
      minMarks: null,
      englishTest: null,
      experienceYears: null,
      other: [],
    },
    funding: {
      type: "unknown",
      tuitionCovered: null,
      monthlyStipend: null,
      currency: null,
      otherBenefits: [],
    },
    guide: { steps: [], documents: [], tips: [], timeline: [] },
    details: undefined,
    cycles: [],
    sources: [],
    verification: input.verification ?? "verified",
    grades: [],
    firstSeen: now.toISOString(),
    lastUpdated: now.toISOString(),
  }

  const mergedCycles = cleanCycles(
    existing
      ? mergeCycles(existing.cycles, cycles, today, rejectedApplyUrls)
      : dedupeCycles(cycles),
    today,
  )

  // Only the fields the verifier passed may replace published values. A
  // flagged field keeps the existing value (or stays empty), never the draft.
  // Exception: an unverified listing has no verified facts by definition, so it
  // keeps what the research reported (under the unverified badge) rather than
  // publishing an empty card. A missing value still reads "Not listed".
  const levelList = (field: "fundedLevels" | "applicantStages"): StudyLevel[] =>
    keep(field) ? normalizeLevels(draft[field]) : base[field]

  const eligibility = { ...base.eligibility }
  if (keep("eligibility.nationalities")) {
    eligibility.nationalities = normalizeTextList(draft.eligibility.nationalities)
  }
  if (keep("eligibility.other")) eligibility.other = normalizeTextList(draft.eligibility.other)
  if (keep("eligibility.ageMax")) eligibility.ageMax = normalizeNumber(draft.eligibility.ageMax)
  if (keep("eligibility.minMarks")) eligibility.minMarks = normalizeText(draft.eligibility.minMarks)
  if (keep("eligibility.englishTest")) {
    eligibility.englishTest = normalizeText(draft.eligibility.englishTest)
  }
  if (keep("eligibility.experienceYears")) {
    eligibility.experienceYears = normalizeNumber(draft.eligibility.experienceYears)
  }
  if (keep("eligibility.minDegree")) eligibility.minDegree = normalizeLevel(draft.eligibility.minDegree)

  const funding = { ...base.funding }
  if (keep("funding.type")) funding.type = normalizeFundingType(draft.funding.type)
  if (keep("funding.tuitionCovered")) {
    const tuition = normalizeBoolean(draft.funding.tuitionCovered)
    if (tuition !== null) funding.tuitionCovered = tuition
  }
  if (keep("funding.monthlyStipend")) {
    funding.monthlyStipend = normalizeNumber(draft.funding.monthlyStipend)
  }
  if (keep("funding.currency")) funding.currency = normalizeText(draft.funding.currency)
  if (keep("funding.otherBenefits")) {
    funding.otherBenefits = normalizeTextList(draft.funding.otherBenefits)
  }

  const guide = { ...base.guide }
  for (const key of ["steps", "documents", "tips", "timeline"] as const) {
    if (keep(`guide.${key}`)) {
      guide[key] = cleanGuideList(key, normalizeTextList(draft.guide[key]))
    }
  }

  return {
    ...base,
    title: normalizeText(draft.title) ?? base.title,
    provider: normalizeText(draft.provider) ?? base.provider,
    providerType: draft.providerType || base.providerType,
    country: normalizeText(draft.country) ?? base.country,
    fundedLevels: levelList("fundedLevels"),
    applicantStages: levelList("applicantStages"),
    fields: keep("fields") ? normalizeTextList(draft.fields) : base.fields,
    eligibility,
    funding,
    guide,
    // An empty draft never erases details already published from an earlier
    // verified run; only real blocks replace the stored list.
    details: (keep("details") ? normalizeDetails(draft.details) : undefined) ?? base.details,
    cycles: mergedCycles,
    sources: refreshProgramSources(base.sources, draftSources, today),
    verification: input.verification ?? base.verification,
    lastUpdated: now.toISOString(),
  }
}

function hasAnyDate(cycle: Cycle): boolean {
  return Object.values(cycle.dates).some((date) => date !== null)
}

/** A cycle that names no date and no apply page is a placeholder, not history. */
function isEmptyCycle(cycle: Cycle): boolean {
  return !hasAnyDate(cycle) && cycle.apply.url === null
}

const GENERIC_CYCLE_KEYS = new Set([
  "current",
  "current-cycle",
  "general",
  "annual",
  "next",
  "next-cycle",
  "ongoing",
])

/** "General" or "Next cycle" adds nothing beside a real cycle. */
function isGenericEmptyCycle(cycle: Cycle): boolean {
  return isEmptyCycle(cycle) && GENERIC_CYCLE_KEYS.has(levelKey(cycle.label ?? ""))
}

function mergeCycles(
  existing: Cycle[],
  incoming: Cycle[],
  today: string,
  rejectedApplyUrls: ReadonlySet<string>,
): Cycle[] {
  const cycles = existing.map((cycle) => ({ ...cycle }))
  for (const cycle of incoming) {
    const index = cycles.findIndex((entry) => entry.cycleId === cycle.cycleId)
    if (index >= 0) {
      const current = cycles[index]!
      const dates = { ...current.dates }
      for (const field of ["opens", "deadline", "resultsDate", "studyStart"] as const) {
        if (cycle.dates[field] !== null) dates[field] = cycle.dates[field]
      }
      // A verifier-rejected URL clears the whole apply block: a portal name and
      // fee without a working page would still point the student at a dead end.
      const apply = rejectedApplyUrls.has(cycle.cycleId)
        ? { url: null, portalName: null, fee: null }
        : { ...current.apply }
      if (cycle.apply.url !== null) {
        apply.url = cycle.apply.url
        if (cycle.apply.portalName !== null) apply.portalName = cycle.apply.portalName
        if (cycle.apply.fee !== null) apply.fee = cycle.apply.fee
      }
      cycles[index] = {
        ...current,
        label: cycle.label ?? current.label,
        dates,
        apply,
        // Re-derive after the merge: the incoming cycle may only name dates
        // that were already stored, and status must match the dates kept.
        status: statusFor(dates, today, cycle.status ?? current.status),
      }
    } else {
      // A generic "General" or "Next cycle" placeholder adds nothing beside a
      // cycle that is already stored. A year-labelled empty cycle still enters
      // history, because its identity is real even when its dates are not.
      if (isGenericEmptyCycle(cycle) && cycles.length > 0) continue
      cycles.push(cycle)
    }
  }
  // Re-derive every cycle, including the stored ones this draft never
  // mentioned: a deadline that passed since the last run must close them.
  return cycles.map((cycle) => ({
    ...cycle,
    status: statusForCycle(cycle, today),
  }))
}

function dedupeCycles(cycles: Cycle[]): Cycle[] {
  const used = new Set<string>()
  return cycles.map((cycle) => {
    let cycleId = cycle.cycleId
    let suffix = 2
    while (used.has(cycleId)) {
      cycleId = `${cycle.cycleId}-${suffix}`
      suffix += 1
    }
    used.add(cycleId)
    return { ...cycle, cycleId }
  })
}

function slugFor(title: string): string {
  return (
    title
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "scholarship"
  )
}

/** Validate, then write via temp file + rename so readers never see a partial file. */
export function writeProgramFile(program: Program, dataDir: string): void {
  const parsed = parseProgram(program)
  mkdirSync(dataDir, { recursive: true })

  const filePath = path.join(dataDir, `${parsed.programId}.json`)
  const tempPath = `${filePath}.tmp`
  writeFileSync(tempPath, `${JSON.stringify(parsed, null, 2)}\n`, "utf8")
  renameSync(tempPath, filePath)
}

/** Flip the public site from demo data to live data after a clean run. */
export function setRunStatusLive(runStatusPath: string, now: Date): void {
  const tempPath = `${runStatusPath}.tmp`
  writeFileSync(
    tempPath,
    `${JSON.stringify({ mode: "live", lastSuccessfulRun: now.toISOString() }, null, 2)}\n`,
    "utf8",
  )
  renameSync(tempPath, runStatusPath)
}
