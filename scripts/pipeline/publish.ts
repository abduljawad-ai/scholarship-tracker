// Merge extracted facts into published program data and write it atomically.
// There is no trust score and no per-fact evidence: the program carries one
// page-level source list, and a missing value stays missing.
import { mkdirSync, renameSync, writeFileSync } from "node:fs"
import path from "node:path"
import { deriveCycleStatus } from "../../src/lib/cycle-status"
import { parseProgram, type Cycle, type Program, type ProgramSource } from "../../src/lib/schema"
import type { ExtractedCycle, Extraction, SourceConfig } from "./types"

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
  urls: string[],
  today: string,
): ProgramSource[] {
  const next = existing.map((entry) => ({ ...entry }))
  for (const url of urls) {
    if (!url.startsWith("https://")) continue
    const match = next.find((entry) => entry.url === url)
    if (match) {
      if (today > match.lastVerified) match.lastVerified = today
    } else {
      next.push({ url, title: null, lastVerified: today })
    }
  }
  return next
}

function statusFor(
  dates: Cycle["dates"],
  today: string,
  fallback: Cycle["status"],
): Cycle["status"] {
  if (fallback === "archived") return "archived"
  return deriveCycleStatus({ opens: dates.opens, deadline: dates.deadline }, today) ?? fallback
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
            steps: [...extraction.guide.steps],
            documents: [...extraction.guide.documents],
            tips: [...extraction.guide.tips],
            timeline: [...extraction.guide.timeline],
          }
        : program.guide,
    details: extraction.details ?? program.details,
    sources: refreshProgramSources(program.sources, source.pageUrls, options.today),
    cycles,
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
      tuitionCovered: false,
      monthlyStipend: null,
      currency: null,
      otherBenefits: [],
    },
    guide,
    details: input.extraction.details,
    cycles,
    sources: refreshProgramSources([], input.source.pageUrls, input.today),
    firstSeen: input.now.toISOString(),
    lastUpdated: input.now.toISOString(),
  }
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
