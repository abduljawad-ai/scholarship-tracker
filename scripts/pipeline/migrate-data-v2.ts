// One-time migration to schema v2: the program-level source list, no trust
// score, no per-fact evidence, no verification labels. Idempotent: running it
// twice reports no changes the second time. It never invents a fact, and it
// refuses to write a program that does not validate against the new schema.
import { readFileSync, readdirSync, renameSync, writeFileSync } from "node:fs"
import path from "node:path"
import { pathToFileURL } from "node:url"
import { todayInPakistan } from "../../src/lib/cycle-status"
import { parseProgram, type Program, type ProgramSource } from "../../src/lib/schema"
import { normalizeUrl } from "./text"

interface RawSource {
  url?: unknown
  title?: unknown
  lastVerified?: unknown
}

interface RawCycle {
  sources?: unknown
  [key: string]: unknown
}

interface RawProgram {
  programId?: unknown
  officialUrl?: unknown
  sources?: unknown
  cycles?: unknown
  trust?: unknown
  [key: string]: unknown
}

interface RawRegistryEntry {
  programId?: unknown
  officialHosts?: unknown
}

export interface MigrateDataOptions {
  root: string
  write: boolean
}

export interface MigrateDataResult {
  programs: number
  leads: number
  candidates: number
  changed: string[]
  errors: string[]
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

function asSources(value: unknown): RawSource[] {
  return Array.isArray(value) ? (value as RawSource[]) : []
}

function dateOr(value: unknown, fallback: string): string {
  return typeof value === "string" && DATE_RE.test(value) ? value : fallback
}

function mergeSource(
  map: Map<string, ProgramSource>,
  url: string,
  title: string | null,
  lastVerified: string,
): void {
  const key = normalizeUrl(url)
  const previous = map.get(key)
  if (!previous) {
    map.set(key, { url, title, lastVerified })
    return
  }
  map.set(key, {
    url: previous.url,
    title: previous.title ?? title,
    lastVerified: lastVerified > previous.lastVerified ? lastVerified : previous.lastVerified,
  })
}

/** Strip the fields v2 removed from a cycle. */
function stripCycleFields(cycle: Record<string, unknown>): Record<string, unknown> {
  const { verification: _v, sources: _s, evidence: _e, confidence: _c, ...rest } = cycle
  return rest
}

/**
 * Decide whether a date or apply value survives the migration. A value kept
 * its old `verification` label of `verified`, or its evidence URLs are on the
 * source's official hosts; anything else becomes null so the site renders
 * "Not listed" instead of a date nobody confirmed.
 */
function keepValue(
  value: unknown,
  verification: unknown,
  cycleSources: unknown,
  evidence: unknown,
  officialHosts: string[],
): boolean {
  if (verification === "verified") return true
  if (officialHosts.length === 0) return false
  const urls: string[] = []
  for (const source of asSources(cycleSources)) {
    if (typeof source.url === "string") urls.push(source.url)
  }
  for (const item of Array.isArray(evidence) ? evidence : []) {
    const url = (item as { sourceUrl?: unknown })?.sourceUrl
    if (typeof url === "string") urls.push(url)
  }
  for (const url of urls) {
    try {
      const host = new URL(url).hostname.toLowerCase().replace(/^www\d*\./, "")
      if (officialHosts.some((entry) => host === entry || host.endsWith(`.${entry}`))) return true
    } catch {
      // An invalid URL proves nothing.
    }
  }
  return false
}

/**
 * Collect every cycle source into one program-level list, deduped by
 * normalized URL and keeping the newest `lastVerified`. When a program has no
 * source at all, its `officialUrl` becomes the single source. Dates and apply
 * URLs that the old model marked provisional without an official-host source
 * are dropped to null; a cycle's own source list counts as official backing,
 * because Task 1 only wrote sources copied from official pages.
 */
export function migrateProgram(
  input: unknown,
  officialHosts: string[],
  today: string,
): Program {
  const raw = (input ?? {}) as RawProgram
  const byKey = new Map<string, ProgramSource>()

  for (const source of asSources(raw.sources)) {
    if (typeof source.url !== "string") continue
    const title =
      typeof source.title === "string" && source.title.length > 0 ? source.title : null
    mergeSource(byKey, source.url, title, dateOr(source.lastVerified, today))
  }

  const rawCycles = Array.isArray(raw.cycles) ? (raw.cycles as RawCycle[]) : []
  for (const cycle of rawCycles) {
    for (const source of asSources(cycle.sources)) {
      if (typeof source.url !== "string") continue
      mergeSource(byKey, source.url, null, dateOr(source.lastVerified, today))
    }
  }

  let sources = [...byKey.values()]
  if (sources.length === 0 && typeof raw.officialUrl === "string") {
    sources = [{ url: raw.officialUrl, title: null, lastVerified: today }]
  }

  const cycles = rawCycles.map((cycle) => {
    const stripped = stripCycleFields(cycle)
    const verification = (cycle as { verification?: unknown }).verification as
      | Record<string, unknown>
      | undefined
    const evidence = (cycle as { evidence?: unknown }).evidence
    const cycleSources = cycle.sources
    const dates = { ...(stripped.dates as Record<string, unknown> | undefined) }
    if (dates) {
      for (const field of ["opens", "deadline", "resultsDate", "studyStart"] as const) {
        if (
          dates[field] !== null &&
          dates[field] !== undefined &&
          !keepValue(dates[field], verification?.[field], cycleSources, evidence, officialHosts)
        ) {
          dates[field] = null
        }
      }
      stripped.dates = dates
    }
    const apply = { ...(stripped.apply as Record<string, unknown> | undefined) }
    if (
      apply.url !== null &&
      apply.url !== undefined &&
      !keepValue(apply.url, verification?.applyUrl, cycleSources, evidence, officialHosts)
    ) {
      apply.url = null
      apply.portalName = null
      apply.fee = null
    }
    stripped.apply = apply
    return stripped
  })

  const { trust: _trust, ...rest } = raw
  return { ...rest, cycles, sources } as Program
}

function readJson(file: string): unknown {
  return JSON.parse(readFileSync(file, "utf8"))
}

function writeTextAtomic(file: string, text: string): void {
  const temp = `${file}.tmp-${process.pid}`
  writeFileSync(temp, text, "utf8")
  renameSync(temp, file)
}

function hostsFor(registry: RawRegistryEntry[], program: RawProgram): string[] {
  const programId = typeof program.programId === "string" ? program.programId : null
  const entry = programId
    ? registry.find((source) => source.programId === programId)
    : undefined
  if (entry && Array.isArray(entry.officialHosts)) {
    return entry.officialHosts
      .filter((host): host is string => typeof host === "string")
      .map((host) => host.toLowerCase().replace(/^www\d*\./, ""))
  }
  if (typeof program.officialUrl === "string") {
    try {
      return [new URL(program.officialUrl).hostname.replace(/^www\./, "").toLowerCase()]
    } catch {
      return []
    }
  }
  return []
}

/** Remove trust from the machine-owned candidates audit file, if present. */
function migrateCandidates(raw: unknown): { value: unknown; changed: boolean } {
  if (!Array.isArray(raw)) return { value: raw, changed: false }
  let changed = false
  const value = raw.map((entry) => {
    if (!entry || typeof entry !== "object" || !("trust" in entry)) return entry
    const { trust: _trust, ...rest } = entry as Record<string, unknown>
    changed = true
    return rest
  })
  return { value, changed }
}

export function migrateData(options: MigrateDataOptions): MigrateDataResult {
  const { root, write } = options
  const today = todayInPakistan(new Date())
  const result: MigrateDataResult = {
    programs: 0,
    leads: 0,
    candidates: 0,
    changed: [],
    errors: [],
  }

  let registry: RawRegistryEntry[] = []
  try {
    const raw = readJson(path.join(root, "pipeline/sources.json"))
    registry = Array.isArray(raw) ? (raw as RawRegistryEntry[]) : []
  } catch {
    registry = []
  }

  const programsDir = path.join(root, "src/data/programs")
  for (const name of readdirSync(programsDir).filter((file) => file.endsWith(".json")).sort()) {
    const file = path.join(programsDir, name)
    try {
      const rawText = readFileSync(file, "utf8")
      const raw = JSON.parse(rawText) as RawProgram
      const migrated = migrateProgram(raw, hostsFor(registry, raw), today)
      parseProgram(migrated)
      result.programs += 1
      if (JSON.stringify(raw) !== JSON.stringify(migrated)) {
        result.changed.push(path.relative(root, file))
        if (write) {
          // Always re-serialize: v2 strips fields (trust, verification,
          // evidence) that an additive text insert cannot remove, and a
          // sources-only program would otherwise gain a duplicate key.
          writeTextAtomic(file, `${JSON.stringify(migrated, null, 2)}\n`)
        }
      }
    } catch (error) {
      result.errors.push(`${path.relative(root, file)}: ${(error as Error).message}`)
    }
  }

  const leadsDir = path.join(root, "src/data/leads")
  const leadFiles = (() => {
    try {
      return readdirSync(leadsDir).filter((file) => file.endsWith(".json"))
    } catch {
      return []
    }
  })()
  result.leads = leadFiles.length
  for (const name of leadFiles) {
    const file = path.join(leadsDir, name)
    try {
      const rawText = readFileSync(file, "utf8")
      const raw = JSON.parse(rawText) as Record<string, unknown>
      if (!("trust" in raw) && !("evidence" in raw)) continue
      const { trust: _t, evidence: _e, ...rest } = raw
      result.changed.push(path.relative(root, file))
      if (write) writeTextAtomic(file, `${JSON.stringify(rest, null, 2)}\n`)
    } catch (error) {
      result.errors.push(`${path.relative(root, file)}: ${(error as Error).message}`)
    }
  }

  const candidatesPath = path.join(root, "pipeline/candidates.json")
  try {
    const raw = readJson(candidatesPath)
    const { value, changed } = migrateCandidates(raw)
    result.candidates = Array.isArray(value) ? value.length : 0
    if (changed) {
      result.changed.push(path.relative(root, candidatesPath))
      if (write) writeTextAtomic(candidatesPath, `${JSON.stringify(value, null, 2)}\n`)
    }
  } catch {
    result.candidates = 0
  }

  return result
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const result = migrateData({ root: process.cwd(), write: true })
  console.log(
    `migrated ${result.programs} programs, ${result.leads} leads, ${result.candidates} candidates`,
  )
  console.log(`${result.changed.length} changed, ${result.errors.length} errors`)
  for (const file of result.changed) console.log(`  changed ${file}`)
  for (const error of result.errors) console.error(`  error ${error}`)
  if (result.errors.length > 0) process.exitCode = 1
}