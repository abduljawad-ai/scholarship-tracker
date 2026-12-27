// A detail block renders when the view can understand its shape. The five
// fixed types plus status lists are first-class; natural field names and
// unknown future block types are classified by the shared render reference
// into one of the same views, never a crash and never a bespoke component.
import { DETAIL_BLOCK_TYPES, DetailBlockSchema, type DetailBlock, type DetailBlockType } from "./schema"
import { matchRenderLevel, type RenderTone } from "./render-reference"

const KNOWN = new Set<string>(DETAIL_BLOCK_TYPES)

export function isRenderable(block: unknown): block is DetailBlock {
  if (block === null || typeof block !== "object") return false
  const type = (block as { type?: unknown }).type
  return typeof type === "string" && KNOWN.has(type)
}

export function renderableBlocks(blocks: DetailBlock[] | undefined): DetailBlock[] {
  return (blocks ?? []).filter(isRenderable)
}

export interface DetailLevelItem {
  label: string
  level: string
  tone: RenderTone
}

/**
 * A block prepared for rendering. The page collects whatever the AI returned;
 * this view keeps the known shapes and turns anything else into one of them,
 * so a new fact type never needs a bespoke component.
 */
export type DetailBlockView =
  | { type: "heading"; heading: string }
  | { type: "paragraph"; heading?: string; text: string }
  | { type: "bullets"; heading?: string; items: string[]; ordered: boolean }
  | { type: "key-values"; heading?: string; rows: Array<[string, string]> }
  | { type: "table"; heading?: string; columns: string[]; rows: string[][] }
  | { type: "levels"; heading?: string; items: DetailLevelItem[] }

const reservedKeys = new Set(["type", "heading", "title", "label", "name", "sourceUrl", "quote"])
const forbiddenKeys = new Set(["sourceUrl", "quote"])
const ITEMS_KEYS = ["items", "bullets", "list", "points", "steps"] as const
const TEXT_KEYS = ["text", "body", "content", "description", "paragraph", "copy", "summary"] as const
const HEADING_KEYS = ["heading", "title", "label", "name", "subheading"] as const
const STATUS_KEYS = [
  "status",
  "level",
  "priority",
  "need",
  "requiredness",
  "requirement",
  "importance",
  "state",
  "tone",
] as const

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function cleanString(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : null
}

function firstString(record: Record<string, unknown>, keys: readonly string[]): string | null {
  for (const key of keys) {
    const value = cleanString(record[key])
    if (value !== null) return value
  }
  return null
}

function firstPresent(
  record: Record<string, unknown>,
  keys: readonly string[],
): { key: string; value: unknown } | null {
  for (const key of keys) {
    if (Object.prototype.hasOwnProperty.call(record, key) && record[key] !== undefined) {
      return { key, value: record[key] }
    }
  }
  return null
}

function optionalHeading(value: unknown): { heading?: string } {
  const heading = cleanString(value)
  return heading === null ? {} : { heading }
}

function keyOf(value: unknown): string | null {
  if (typeof value !== "string") return null
  const key = value.trim()
  return key.length > 0 ? key : null
}

function humanizeKey(key: string): string {
  const spaced = key
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .trim()
    .toLowerCase()
  return spaced.charAt(0).toUpperCase() + spaced.slice(1)
}

/** Scalars and string arrays read as one value; anything nested is dropped. */
function scalarText(value: unknown): string | null {
  if (typeof value === "string") return cleanString(value)
  if (typeof value === "number" && Number.isFinite(value)) return String(value)
  if (typeof value === "boolean") return value ? "Yes" : "No"
  if (Array.isArray(value)) {
    const parts = value
      .map((item) =>
        typeof item === "string"
          ? cleanString(item)
          : typeof item === "number" && Number.isFinite(item)
            ? String(item)
            : null,
      )
      .filter((part): part is string => part !== null)
    return parts.length > 0 ? parts.join(", ") : null
  }
  return null
}

function normalizeBulletStrings(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value
    .map((item) => {
      if (typeof item === "string") return cleanString(item)
      if (typeof item === "number" && Number.isFinite(item)) return String(item)
      return null
    })
    .filter((item): item is string => item !== null)
}

/**
 * Detect a list of items carrying a priority/status word from the shared
 * reference, for example `{label: "CNIC", status: "needed"}`.
 */
function detectLevelItems(value: unknown): DetailLevelItem[] | null {
  if (!Array.isArray(value) || value.length === 0) return null
  const items: DetailLevelItem[] = []
  for (const entry of value) {
    if (!isPlainObject(entry)) return null
    const label = firstString(entry, ["label", "name", "title", "item", "text"])
    const statusKey = STATUS_KEYS.find((key) => entry[key] !== undefined)
    const statusRaw = statusKey === undefined ? null : cleanString(entry[statusKey])
    const match = matchRenderLevel(statusRaw)
    const explicitTone =
      entry.tone === "open" || entry.tone === "soon" || entry.tone === "shut"
        ? entry.tone
        : null
    if (label === null) return null
    if (match === null && (statusRaw === null || explicitTone === null)) return null
    const id = match?.id ?? humanizeKey(statusRaw ?? "").toLowerCase().replace(/\s+/g, "-")
    if (id.length === 0) return null
    items.push({
      label,
      level: id,
      tone: match?.tone ?? explicitTone ?? "open",
    })
  }
  return items.length > 0 ? items : null
}

function pairFromRow(row: unknown): [string, string] | null {
  if (Array.isArray(row)) {
    if (row.length < 2) return null
    const key = keyOf(row[0])
    const value = scalarText(row[1])
    return key !== null && value !== null ? [key, value] : null
  }
  if (!isPlainObject(row)) return null
  const key = firstString(row, ["key", "label", "name", "field", "term"])
  const valueRaw = row.value ?? row.val ?? row.answer ?? row.detail ?? row.description
  const value = scalarText(valueRaw)
  return key !== null && value !== null ? [key, value] : null
}

function rowsToPairs(value: unknown): Array<[string, string]> {
  const rows: Array<[string, string]> = []
  if (Array.isArray(value)) {
    for (const row of value) {
      const pair = pairFromRow(row)
      if (pair !== null) rows.push(pair)
    }
    return rows
  }
  if (isPlainObject(value)) {
    for (const [key, raw] of Object.entries(value)) {
      const label = keyOf(key)
      const text = scalarText(raw)
      if (label !== null && text !== null) rows.push([label, text])
    }
  }
  return rows
}

interface ColumnRef {
  label: string
  rawKey: string
}

function tableColumns(explicit: unknown, rawRows: unknown[]): ColumnRef[] {
  const columnNames = Array.isArray(explicit)
    ? explicit.map((column) => cleanString(column)).filter((column): column is string => column !== null)
    : []
  if (columnNames.length > 0) {
    return columnNames.map((label) => ({ label, rawKey: label }))
  }
  const first = rawRows.find((row) => isPlainObject(row))
  if (first === undefined || !isPlainObject(first)) return []
  return Object.keys(first).map((key) => ({ label: humanizeKey(key), rawKey: key }))
}

function tableCell(row: unknown, column: ColumnRef, index: number): string {
  if (Array.isArray(row)) return scalarText(row[index]) ?? ""
  if (isPlainObject(row)) {
    if (Object.prototype.hasOwnProperty.call(row, column.rawKey)) {
      return scalarText(row[column.rawKey]) ?? ""
    }
    const key = Object.keys(row).find(
      (candidate) => humanizeKey(candidate) === column.label || candidate === column.label,
    )
    return key === undefined ? "" : (scalarText(row[key]) ?? "")
  }
  return index === 0 ? (scalarText(row) ?? "") : ""
}

function normalizeTable(
  heading: string | null | undefined,
  rawColumns: unknown,
  rawRows: unknown,
): DetailBlockView | null {
  if (!Array.isArray(rawRows)) return null
  const columns = tableColumns(rawColumns, rawRows)
  if (columns.length === 0) return null
  const rows = rawRows
    .filter((row) => Array.isArray(row) || isPlainObject(row))
    .map((row) => columns.map((column, index) => tableCell(row, column, index)))
    .filter((row) => row.some((cell) => cell.length > 0))
  if (rows.length === 0) return null
  return {
    type: "table",
    ...optionalHeading(heading ?? undefined),
    columns: columns.map((column) => column.label),
    rows,
  }
}

function normalizeKnown(
  block: Record<string, unknown>,
  headingOverride?: string | null,
): DetailBlockView | null {
  const heading = headingOverride ?? null
  switch (block.type) {
    case "heading": {
      const value = cleanString(block.heading) ?? firstString(block, HEADING_KEYS)
      return value === null ? null : { type: "heading", heading: value }
    }
    case "paragraph": {
      const text = firstString(block, TEXT_KEYS)
      if (text === null) return null
      return { type: "paragraph", ...optionalHeading(heading), text }
    }
    case "bullets": {
      const itemsRaw = firstPresent(block, ITEMS_KEYS)?.value
      const levels = detectLevelItems(itemsRaw)
      if (levels !== null) {
        return { type: "levels", ...optionalHeading(heading), items: levels }
      }
      const items = normalizeBulletStrings(itemsRaw)
      if (items.length === 0) return null
      return {
        type: "bullets",
        ...optionalHeading(heading),
        items,
        ordered: block.ordered === true,
      }
    }
    case "key-values": {
      const rowsRaw = firstPresent(block, ["rows", "facts", "entries", "attributes", "kv", "keyValues"])?.value
      const rows = rowsToPairs(rowsRaw)
      if (rows.length === 0) return null
      return { type: "key-values", ...optionalHeading(heading), rows }
    }
    case "table": {
      const columnsRaw = block.columns ?? block.headers
      const rowsRaw = block.rows ?? block.records ?? block.data
      const table = normalizeTable(heading, columnsRaw, rowsRaw)
      return table
    }
    case "levels": {
      const items = detectLevelItems(block.items)
      if (items === null) return null
      return { type: "levels", ...optionalHeading(heading), items }
    }
    default:
      return null
  }
}

/**
 * Natural field names and arbitrary future blocks: classify by shape before
 * falling back to scalar key/value rows. This is the shared pattern matcher
 * described by render-reference.json.
 */
function normalizeNatural(block: Record<string, unknown>): DetailBlockView | null {
  const explicitType = cleanString(block.type)?.toLowerCase() ?? null
  const heading = firstString(block, HEADING_KEYS)
  const contentKeys = Object.keys(block).filter((key) => !reservedKeys.has(key) && key !== "type")
  const onlyHeading =
    heading !== null &&
    contentKeys.every((key) => (HEADING_KEYS as readonly string[]).includes(key))
  if (onlyHeading) {
    // An explicit unknown type with no content is unreadable; natural objects
    // that only name a section are headings.
    return explicitType === null ? { type: "heading", heading } : null
  }

  const text = firstString(block, TEXT_KEYS)
  if (text !== null) {
    return { type: "paragraph", ...optionalHeading(heading), text }
  }

  const itemsEntry = firstPresent(block, ITEMS_KEYS)
  if (itemsEntry !== null) {
    const levels = detectLevelItems(itemsEntry.value)
    if (levels !== null) {
      return { type: "levels", ...optionalHeading(heading), items: levels }
    }
    const items = normalizeBulletStrings(itemsEntry.value)
    if (items.length > 0) {
      const ordered =
        block.ordered === true ||
        itemsEntry.key === "steps" ||
        (explicitType !== null && /ordered|numbered|steps?/.test(explicitType))
      return { type: "bullets", ...optionalHeading(heading), items, ordered }
    }
  }

  const columnsEntry = firstPresent(block, ["columns", "headers"])
  const rowsEntry = firstPresent(block, ["rows", "records", "data"])
  if (columnsEntry !== null && rowsEntry !== null) {
    const table = normalizeTable(heading, columnsEntry.value, rowsEntry.value)
    if (table !== null) return table
  }

  const keyRowsEntry = firstPresent(block, ["rows", "facts", "entries", "attributes", "kv", "keyValues"])
  if (keyRowsEntry !== null) {
    const rows = rowsToPairs(keyRowsEntry.value)
    if (rows.length > 0) return { type: "key-values", ...optionalHeading(heading), rows }
  }

  if (rowsEntry !== null && Array.isArray(rowsEntry.value)) {
    const hasObjectRows = rowsEntry.value.some((row) => isPlainObject(row))
    if (hasObjectRows) {
      const table = normalizeTable(heading, undefined, rowsEntry.value)
      if (table !== null) return table
    }
  }

  const objectRowsEntry = firstPresent(block, ["fields", "attributes", "properties", "meta"])
  if (objectRowsEntry !== null && isPlainObject(objectRowsEntry.value)) {
    const rows = rowsToPairs(objectRowsEntry.value)
    if (rows.length > 0) return { type: "key-values", ...optionalHeading(heading), rows }
  }

  return null
}

/**
 * Future fact types: every top-level scalar becomes a labelled row. A
 * `timeline` with `events: [...]` thus reads as a key-values block, and a
 * plain string becomes a paragraph.
 */
function normalizeUnknown(block: Record<string, unknown>): DetailBlockView | null {
  const rows: Array<[string, string]> = []
  for (const [key, value] of Object.entries(block)) {
    if (reservedKeys.has(key)) continue
    const text = scalarText(value)
    if (text === null) continue
    rows.push([humanizeKey(key), text])
  }
  if (rows.length === 0) return null
  const heading = cleanString(block.heading) ?? "Details"
  return { type: "key-values", heading, rows }
}

function normalizeOne(block: unknown): DetailBlockView | null {
  if (typeof block === "string") {
    const text = cleanString(block)
    return text === null ? null : { type: "paragraph", text }
  }
  if (Array.isArray(block)) {
    const items = normalizeBulletStrings(block)
    if (items.length === 0) return null
    return { type: "bullets", items, ordered: false }
  }
  if (!isPlainObject(block)) return null

  const heading = cleanString(block.heading) ?? firstString(block, ["title", "label", "name", "subheading"])
  if (isRenderable(block)) {
    const known = normalizeKnown(block, heading)
    if (known !== null) return known
    // An explicit known type with an invalid shape is dropped, never allowed
    // to turn into an accidental fallback row.
    return null
  }

  const natural = normalizeNatural(block)
  if (natural !== null) return natural
  return normalizeUnknown(block)
}

export function normalizeDetailBlocks(blocks: unknown): DetailBlockView[] {
  if (!Array.isArray(blocks)) return []
  const views: DetailBlockView[] = []
  for (const block of blocks) {
    const view = normalizeOne(block)
    if (view !== null) views.push(view)
  }
  return views
}

/** True when a raw block carries per-fact proof that must never publish. */
export function hasForbiddenDetailKeys(block: unknown): boolean {
  if (!isPlainObject(block)) return false
  return [...forbiddenKeys].some((key) => Object.prototype.hasOwnProperty.call(block, key))
}

function viewToCanonical(view: DetailBlockView): unknown {
  switch (view.type) {
    case "heading":
      return { type: "heading", heading: view.heading }
    case "paragraph":
      return {
        type: "paragraph",
        ...(view.heading !== undefined ? { heading: view.heading } : {}),
        text: view.text,
      }
    case "bullets":
      return {
        type: "bullets",
        ...(view.heading !== undefined ? { heading: view.heading } : {}),
        items: view.items,
        ...(view.ordered ? { ordered: true } : {}),
      }
    case "key-values":
      return {
        type: "key-values",
        ...(view.heading !== undefined ? { heading: view.heading } : {}),
        rows: view.rows,
      }
    case "table":
      return {
        type: "table",
        ...(view.heading !== undefined ? { heading: view.heading } : {}),
        columns: view.columns,
        rows: view.rows,
      }
    case "levels":
      return {
        type: "levels",
        ...(view.heading !== undefined ? { heading: view.heading } : {}),
        items: view.items,
      }
  }
}

/**
 * Normalise any raw AI/JSON blocks into the strict published shapes. Blocks
 * carrying per-fact `sourceUrl`/`quote` proof are dropped, and malformed
 * entries are skipped without taking the rest of the details with them.
 */
export function coerceDetailBlocks(blocks: unknown): DetailBlock[] {
  if (!Array.isArray(blocks)) return []
  const kept: DetailBlock[] = []
  for (const block of blocks) {
    if (hasForbiddenDetailKeys(block)) continue
    const view = normalizeOne(block)
    if (view === null) continue
    const parsed = DetailBlockSchema.safeParse(viewToCanonical(view))
    if (parsed.success) kept.push(parsed.data)
  }
  return kept
}

export type { DetailBlock, DetailBlockType }
