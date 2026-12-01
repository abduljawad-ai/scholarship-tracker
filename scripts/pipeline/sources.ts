// Source registry: the list of official pages the robot is allowed to read.
//
// Two files feed the daily walk:
//   - the curated registry (`sources.json`), hand-owned, the source of truth;
//   - a machine-owned overlay (`discovered-sources.json`) that the router writes
//     when it promotes a discovered lead to a program, so Phase A re-checks that
//     new program on later runs instead of publishing it once and freezing it.
//
// The curated registry always wins on a duplicate sourceId: a human edit must
// never be silently overridden by the robot.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import path from "node:path"
import { z } from "zod"
import { normalizeUrl } from "./text"
import type { SourceConfig } from "./types"

const HttpsUrl = z.string().regex(/^https:\/\/\S+$/, "expected an https URL")
const Slug = z.string().regex(/^[a-z0-9-]+$/, "expected a lowercase slug")

const SourceConfigSchema = z
  .object({
    sourceId: Slug,
    programId: Slug.nullable(),
    provider: z.string().min(1),
    officialHosts: z.array(z.string().min(1)).min(1),
    pageUrls: z.array(HttpsUrl).min(1),
    indexUrls: z.array(HttpsUrl),
    discovery: z.boolean(),
    archived: z.boolean(),
    mode: z.enum(["extract", "monitor"]).default("extract"),
  })
  .strict()

export class SourceRegistryError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "SourceRegistryError"
  }
}

function parseSourceList(raw: unknown, label: string): SourceConfig[] {
  const parsed = z.array(SourceConfigSchema).safeParse(raw)
  if (!parsed.success) {
    throw new SourceRegistryError(`Invalid source registry ${label}: ${parsed.error.message}`)
  }
  return parsed.data
}

function readSourceList(file: string): SourceConfig[] {
  let raw: unknown
  try {
    raw = JSON.parse(readFileSync(file, "utf8"))
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    throw new SourceRegistryError(`Cannot read source registry ${file}: ${message}`)
  }
  return parseSourceList(raw, file)
}

function assertUniqueIds(sources: SourceConfig[]): void {
  const seen = new Set<string>()
  for (const source of sources) {
    if (seen.has(source.sourceId)) {
      throw new SourceRegistryError(`Duplicate sourceId "${source.sourceId}" in registry`)
    }
    seen.add(source.sourceId)
  }
}

/** Load the curated registry only. */
export function loadSources(file: string): SourceConfig[] {
  const sources = readSourceList(file)
  assertUniqueIds(sources)
  return sources
}

/**
 * Load the curated registry merged with the machine-owned discovered overlay.
 * Curated entries win on a duplicate sourceId; the overlay only adds programs
 * the robot discovered and promoted, so they are re-checked on later runs.
 */
export function loadSourcesWithDiscovered(
  registryPath: string,
  discoveredPath: string,
): SourceConfig[] {
  const curated = loadSources(registryPath)
  if (!existsSync(discoveredPath)) return curated

  const discovered = readSourceList(discoveredPath)
  const curatedIds = new Set(curated.map((source) => source.sourceId))
  // The same page must not enter the walk twice. Discovery used to record a
  // URL with a doubled path slash and promote it to a second program beside
  // the curated source, producing an empty duplicate.
  const curatedUrls = new Set(
    curated.map((source) => normalizeUrl(source.pageUrls[0] ?? source.indexUrls[0] ?? "")),
  )
  const merged = [...curated]
  const seen = new Set(curatedIds)
  for (const source of discovered) {
    if (seen.has(source.sourceId)) continue
    const url = normalizeUrl(source.pageUrls[0] ?? source.indexUrls[0] ?? "")
    if (url !== "" && curatedUrls.has(url)) continue
    seen.add(source.sourceId)
    merged.push(source)
  }
  return merged
}

/**
 * Add or replace one machine-owned source in the discovered overlay. Atomic
 * (tmp + rename) and schema-validated so a crash never leaves a half file and a
 * bad entry never poisons the daily walk.
 */
export function writeDiscoveredSource(discoveredPath: string, source: SourceConfig): void {
  const parsed = SourceConfigSchema.safeParse(source)
  if (!parsed.success) {
    throw new SourceRegistryError(
      `Refusing to write invalid discovered source: ${parsed.error.message}`,
    )
  }

  const existing = existsSync(discoveredPath) ? readSourceList(discoveredPath) : []
  const next = existing.filter((entry) => entry.sourceId !== parsed.data.sourceId)
  next.push(parsed.data)

  mkdirSync(path.dirname(discoveredPath), { recursive: true })
  const temp = `${discoveredPath}.tmp`
  writeFileSync(temp, `${JSON.stringify(next, null, 2)}\n`, "utf8")
  renameSync(temp, discoveredPath)
}