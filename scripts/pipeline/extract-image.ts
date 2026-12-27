// Vision extraction: read a scholarship from an image (poster, screenshot,
// scanned notice, or a scanned PDF page) and return the same Extraction schema
// the text path produces. There is no second-model confirmation and no
// evidence: an implausible date or a non-HTTPS apply URL is dropped, never
// guessed.
import { z } from "zod"
import { coerceDetailBlocks } from "../../src/lib/details"
import { renderReferenceText } from "../../src/lib/render-reference"
import { isPlausibleDate, isPlausibleDeadline } from "./dates"
import { loadPrompt, renderPrompt } from "./prompts"
import type {
  AiRequest,
  Extraction,
  PageSnapshot,
  ProviderId,
  Router,
  SourceConfig,
} from "./types"

const IsoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "expected YYYY-MM-DD")

const ExtractedCycleSchema = z
  .object({
    label: z.string().min(1).nullable(),
    status: z.enum(["open", "upcoming", "closed"]).nullable().default(null),
    dates: z
      .object({
        opens: IsoDate.nullable(),
        deadline: IsoDate.nullable(),
        resultsDate: IsoDate.nullable(),
        studyStart: IsoDate.nullable(),
      })
      .strict(),
    apply: z
      .object({
        url: z.string().nullable(),
        portalName: z.string().nullable(),
        fee: z.string().nullable(),
      })
      .strict(),
    evidence: z.array(z.unknown()).optional(),
  })
  .strict()

const GuideSchema = z
  .object({
    steps: z.array(z.string()),
    documents: z.array(z.string()),
    tips: z.array(z.string()),
    timeline: z.array(z.string()),
  })
  .strict()

const ExtractionSchema = z
  .object({
    pageKind: z.enum(["program", "index", "unknown"]),
    cycles: z.array(ExtractedCycleSchema),
    guide: GuideSchema.nullable(),
    details: z
      .unknown()
      .optional()
      .transform((value) => {
        const kept = coerceDetailBlocks(value)
        return kept.length > 0 ? kept : undefined
      }),
  })
  .strict()

const EXTRACT_IMAGE_SYSTEM =
  "You extract scholarship facts from one image. Return JSON only. Never invent or infer a value."

export class ImageExtractionError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "ImageExtractionError"
  }
}

export interface ImageExtractionResult {
  extraction: Extraction
  providerId: ProviderId
  providerIds: ProviderId[]
  warnings: string[]
}

function imageOf(snapshot: PageSnapshot): { mimeType: string; data: string } {
  if (!snapshot.image) {
    throw new ImageExtractionError("No image bytes on the snapshot to read")
  }
  return snapshot.image
}

function buildImageExtractRequest(
  source: SourceConfig,
  snapshot: PageSnapshot,
  promptsDir: string,
): AiRequest {
  const template = loadPrompt("extract-image", promptsDir)
  return {
    task: "extract-image",
    system: EXTRACT_IMAGE_SYSTEM,
    user: renderPrompt(template, {
      provider: source.provider,
      sourceUrl: snapshot.finalUrl,
      renderReference: renderReferenceText(),
    }),
    temperature: 0,
    maxOutputTokens: 4096,
    image: imageOf(snapshot),
  }
}

function parseExtraction(text: string): Extraction {
  const cleaned = text.replace(/```(?:json)?/gi, "").trim()
  const start = cleaned.indexOf("{")
  const end = cleaned.lastIndexOf("}")
  if (start === -1 || end <= start) {
    throw new ImageExtractionError("No JSON object found in the model output")
  }
  let raw: unknown
  try {
    raw = JSON.parse(cleaned.slice(start, end + 1))
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    throw new ImageExtractionError(`Invalid JSON from the model: ${message}`)
  }
  const parsed = ExtractionSchema.safeParse(raw)
  if (!parsed.success) {
    throw new ImageExtractionError(`Extraction schema violation: ${parsed.error.message}`)
  }
  return parsed.data as Extraction
}

const DATE_WINDOWS: Record<"opens" | "resultsDate" | "studyStart", { pastYears: number; futureYears: number }> = {
  opens: { pastYears: 2, futureYears: 3 },
  resultsDate: { pastYears: 0, futureYears: 4 },
  studyStart: { pastYears: 0, futureYears: 4 },
}

/** Drop any date the image does not plausibly support. */
function sanitizeDates(extraction: Extraction, today: string, warnings: Set<string>): void {
  for (const cycle of extraction.cycles) {
    const deadline = cycle.dates.deadline
    if (deadline !== null && !isPlausibleDeadline(deadline, today)) {
      cycle.dates.deadline = null
      warnings.add(`Dropped implausible deadline ${deadline} read from the image`)
    }
    for (const field of ["opens", "resultsDate", "studyStart"] as const) {
      const value = cycle.dates[field]
      if (value === null) continue
      if (!isPlausibleDate(value, today, DATE_WINDOWS[field])) {
        cycle.dates[field] = null
        warnings.add(`Dropped implausible ${field} ${value} read from the image`)
      }
    }
    // An apply URL must be https; a non-https URL never survives here.
    if (cycle.apply.url !== null && !cycle.apply.url.startsWith("https://")) {
      cycle.apply.url = null
      warnings.add("Dropped a non-HTTPS apply URL read from the image")
    }
  }
}

/** Render an image extraction as the text an agent would have read on a page. */
function renderExtraction(extraction: Extraction, url: string): string {
  const lines: string[] = [`Image: ${url}`, `Page kind: ${extraction.pageKind}`]

  extraction.cycles.forEach((cycle, index) => {
    lines.push("", `Cycle ${index + 1}: ${cycle.label ?? "not stated"}`)
    if (cycle.status !== null) lines.push(`Status: ${cycle.status}`)
    for (const field of ["opens", "deadline", "resultsDate", "studyStart"] as const) {
      const value = cycle.dates[field]
      if (value !== null) lines.push(`${field}: ${value}`)
    }
    if (cycle.apply.url !== null) lines.push(`Apply: ${cycle.apply.url}`)
    if (cycle.apply.portalName !== null) lines.push(`Portal: ${cycle.apply.portalName}`)
    if (cycle.apply.fee !== null) lines.push(`Fee: ${cycle.apply.fee}`)
    for (const item of cycle.evidence ?? []) {
      const quote = (item as { quote?: unknown }).quote
      if (typeof quote === "string" && quote.length > 0) lines.push(`> ${quote}`)
    }
  })

  const guide = extraction.guide
  if (guide) {
    const groups: Array<[string, string[]]> = [
      ["Steps", guide.steps],
      ["Documents", guide.documents],
      ["Tips", guide.tips],
      ["Timeline", guide.timeline],
    ]
    for (const [label, items] of groups) {
      if (items.length === 0) continue
      lines.push("", `${label}:`)
      for (const item of items) lines.push(`- ${item}`)
    }
  }

  for (const block of extraction.details ?? []) {
    if ("heading" in block && block.heading) lines.push("", block.heading)
    if (block.type === "paragraph") lines.push(block.text)
    else if (block.type === "bullets") {
      block.items.forEach((item, index) => {
        lines.push(`${block.ordered ? `${index + 1}.` : "-"} ${item}`)
      })
    } else if (block.type === "key-values") {
      for (const [key, value] of block.rows) lines.push(`${key}: ${value}`)
    } else if (block.type === "table") {
      lines.push(block.columns.join(" | "))
      for (const row of block.rows) lines.push(row.join(" | "))
    } else if (block.type === "levels") {
      for (const item of block.items) lines.push(`${item.label}: ${item.level}`)
    }
  }

  return lines.join("\n")
}

/**
 * Read an image page for the research agent. Returns plain text plus warnings;
 * a failed read is an empty text, never a thrown error that aborts the session.
 */
export async function extractImageText(input: {
  source: SourceConfig
  snapshot: PageSnapshot
  router: Router
  promptsDir: string
  today: string
}): Promise<{ text: string; warnings: string[] }> {
  const { source, snapshot, router, promptsDir, today } = input
  const warnings = new Set<string>()
  try {
    const response = await router.complete(
      buildImageExtractRequest(source, snapshot, promptsDir),
    )
    const extraction = parseExtraction(response.text)
    sanitizeDates(extraction, today, warnings)
    return { text: renderExtraction(extraction, snapshot.finalUrl), warnings: [...warnings] }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    warnings.add(`Image read failed: ${message}`)
    return { text: "", warnings: [...warnings] }
  }
}

/** Extract from an image. Never throws on a single implausible fact. */
export async function extractImageScholarship(options: {
  source: SourceConfig
  snapshot: PageSnapshot
  promptsDir: string
  router: Router
  today: string
}): Promise<ImageExtractionResult> {
  const { source, snapshot, promptsDir, router, today } = options
  const warnings = new Set<string>()

  const first = await router.complete(buildImageExtractRequest(source, snapshot, promptsDir))
  const extraction = parseExtraction(first.text)
  sanitizeDates(extraction, today, warnings)

  return {
    extraction,
    providerId: first.providerId,
    providerIds: [first.providerId],
    warnings: [...warnings],
  }
}