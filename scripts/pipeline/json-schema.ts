// One JSON Schema for constrained decoding, derived from the Zod schema that
// already validates the reply. There is no second hand-written schema to drift.
import { z } from "zod"

type JsonSchema = Record<string, unknown>

/**
 * Zod's input side is what the model must produce. A transform (the details
 * block) has no output shape of its own, so it becomes a permissive node
 * instead of failing the whole derivation.
 */
export function toJsonSchema(schema: z.ZodType): JsonSchema {
  const json = z.toJSONSchema(schema, {
    target: "openapi-3.0",
    io: "input",
    unrepresentable: "any",
  }) as JsonSchema
  return closeObjects(json) as JsonSchema
}

/**
 * Every object is closed and every declared property is required. A model that
 * may omit a field tends to omit it; requiring the key and allowing null keeps
 * the reply predictable without inventing a value.
 */
function closeObjects(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(closeObjects)
  if (!node || typeof node !== "object") return node

  const copy = { ...(node as JsonSchema) }
  for (const key of ["anyOf", "oneOf", "allOf"]) {
    if (Array.isArray(copy[key])) copy[key] = (copy[key] as unknown[]).map(closeObjects)
  }
  // Gemini's schema examples use anyOf; the branches of a Zod discriminated
  // union are mutually exclusive anyway, so anyOf states the same set.
  if (Array.isArray(copy.oneOf)) {
    copy.anyOf = copy.oneOf
    delete copy.oneOf
  }
  if (copy.items !== undefined) copy.items = closeObjects(copy.items)

  const properties = copy.properties
  if (copy.type === "object" && properties && typeof properties === "object") {
    const entries = Object.entries(properties as JsonSchema)
    copy.properties = Object.fromEntries(entries.map(([name, value]) => [name, closeObjects(value)]))
    copy.additionalProperties = false
    copy.required = entries.map(([name]) => name)
  }
  return copy
}
