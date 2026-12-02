// A detail block renders only when its type is one the view knows. An unknown
// type (a future block the AI invents) is skipped, never a crash: the page must
// never break because the robot found a new kind of fact.
import { DETAIL_BLOCK_TYPES, type DetailBlock, type DetailBlockType } from "./schema"

const KNOWN = new Set<string>(DETAIL_BLOCK_TYPES)

export function isRenderable(block: unknown): block is DetailBlock {
  if (block === null || typeof block !== "object") return false
  const type = (block as { type?: unknown }).type
  return typeof type === "string" && KNOWN.has(type)
}

export function renderableBlocks(blocks: DetailBlock[] | undefined): DetailBlock[] {
  return (blocks ?? []).filter(isRenderable)
}

/**
 * A block prepared for rendering. The page collects whatever the AI returned;
 * this view keeps the five known shapes and turns anything else into one of
 * them, so a new fact type never needs a bespoke component.
 */
export type DetailBlockView =
  | { type: "heading"; heading: string }
  | { type: "paragraph"; heading?: string; text: string }
  | { type: "bullets"; heading?: string; items: string[]; ordered: boolean }
  | { type: "key-values"; heading?: string; rows: Array<[string, string]> }
  | { type: "table"; heading?: string; columns: string[]; rows: string[][] }

const reservedKeys = new Set(["type", "heading", "sourceUrl", "quote"])

function cleanString(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : null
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

function normalizeKnown(block: Record<string, unknown>): DetailBlockView | null {
  switch (block.type) {
    case "heading": {
      const heading = cleanString(block.heading)
      return heading === null ? null : { type: "heading", heading }
    }
    case "paragraph": {
      const text = cleanString(block.text)
      if (text === null) return null
      return { type: "paragraph", ...optionalHeading(block.heading), text }
    }
    case "bullets": {
      const items = Array.isArray(block.items)
        ? block.items
            .map((item) => cleanString(item))
            .filter((item): item is string => item !== null)
        : []
      if (items.length === 0) return null
      return {
        type: "bullets",
        ...optionalHeading(block.heading),
        items,
        ordered: block.ordered === true,
      }
    }
    case "key-values": {
      const rows: Array<[string, string]> = []
      if (Array.isArray(block.rows)) {
        for (const row of block.rows) {
          if (!Array.isArray(row) || row.length < 2) continue
          const key = keyOf(row[0])
          const value = cleanString(row[1])
          if (key !== null && value !== null) rows.push([key, value])
        }
      }
      if (rows.length === 0) return null
      return { type: "key-values", ...optionalHeading(block.heading), rows }
    }
    case "table": {
      const columns = Array.isArray(block.columns)
        ? block.columns
            .map((column) => cleanString(column))
            .filter((column): column is string => column !== null)
        : []
      if (columns.length === 0) return null
      const rows = Array.isArray(block.rows)
        ? block.rows
            .filter((row): row is unknown[] => Array.isArray(row))
            .map((row) => columns.map((_, index) => cleanString(row[index]) ?? ""))
            .filter((row) => row.some((cell) => cell.length > 0))
        : []
      if (rows.length === 0) return null
      return { type: "table", ...optionalHeading(block.heading), columns, rows }
    }
    default:
      return null
  }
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
    const items = block
      .map((item) => cleanString(item))
      .filter((item): item is string => item !== null)
    if (items.length === 0) return null
    return { type: "bullets", items, ordered: false }
  }
  if (block === null || typeof block !== "object") return null

  const record = block as Record<string, unknown>
  return isRenderable(block) ? normalizeKnown(record) : normalizeUnknown(record)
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

export type { DetailBlock, DetailBlockType }
