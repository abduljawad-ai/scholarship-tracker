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

export type { DetailBlock, DetailBlockType }