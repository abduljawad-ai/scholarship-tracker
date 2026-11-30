// One-time migration to the program-level source list. Idempotent: running it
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

/**
 * Collect every cycle source into one program-level list, deduped by
 * normalized URL and keeping the newest `lastVerified`. When a program has no
 * source at all, its `officialUrl` becomes the single source.
 */
export function migrateProgram(
  input: unknown,
  _officialHosts: string[],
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

  for (const cycle of Array.isArray(raw.cycles) ? (raw.cycles as RawCycle[]) : []) {
    for (const source of asSources(cycle.sources)) {
      if (typeof source.url !== "string") continue
      mergeSource(byKey, source.url, null, dateOr(source.lastVerified, today))
    }
  }

  let sources = [...byKey.values()]
  if (sources.length === 0 && typeof raw.officialUrl === "string") {
    sources = [{ url: raw.officialUrl, title: null, lastVerified: today }]
  }

  return { ...raw, sources } as Program
}

function readJson(file: string): unknown {
  return JSON.parse(readFileSync(file, "utf8"))
}

function writeTextAtomic(file: string, text: string): void {
  const temp = `${file}.tmp-${process.pid}`
  writeFileSync(temp, text, "utf8")
  renameSync(temp, file)
}

/**
 * Append the source list to the raw JSON text instead of re-serializing the
 * whole object. Re-serializing would normalize escapes (`\u2014` vs a literal
 * em dash) and turn a one-field change into a noisy diff. Real programs always
 * have at least one property, so the closing brace is never the first character.
 */
function insertSources(rawText: string, sources: ProgramSource[]): string {
  const trimmed = rawText.trimEnd()
  const close = trimmed.lastIndexOf("}")
  const body = trimmed.slice(0, close).trimEnd()
  const fragment = JSON.stringify(sources, null, 2).replace(/\n/g, "\n  ")
  const separator = body.endsWith("{") ? "\n  " : ",\n  "
  return `${body}${separator}"sources": ${fragment}\n}\n`
}

function hostsFor(registry: RawRegistryEntry[], program: RawProgram): string[] {
  const programId = typeof program.programId === "string" ? program.programId : null
  const entry = programId
    ? registry.find((source) => source.programId === programId)
    : undefined
  if (entry && Array.isArray(entry.officialHosts)) {
    return entry.officialHosts.filter((host): host is string => typeof host === "string")
  }
  if (typeof program.officialUrl === "string") {
    try {
      return [new URL(program.officialUrl).hostname.replace(/^www\./, "")]
    } catch {
      return []
    }
  }
  return []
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
          const text =
            raw.sources === undefined
              ? insertSources(rawText, migrated.sources ?? [])
              : `${JSON.stringify(migrated, null, 2)}\n`
          writeTextAtomic(file, text)
        }
      }
    } catch (error) {
      result.errors.push(`${path.relative(root, file)}: ${(error as Error).message}`)
    }
  }

  const leadsDir = path.join(root, "src/data/leads")
  try {
    result.leads = readdirSync(leadsDir).filter((file) => file.endsWith(".json")).length
  } catch {
    result.leads = 0
  }

  try {
    const candidates = readJson(path.join(root, "pipeline/candidates.json"))
    result.candidates = Array.isArray(candidates) ? candidates.length : 0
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
