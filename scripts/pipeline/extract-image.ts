// Vision extraction: read a scholarship from an image (poster, screenshot,
// scanned notice, or a scanned PDF page) and return the same Extraction schema
// the text path produces. There is no second-model confirmation and no
// evidence: an implausible date or a non-HTTPS apply URL is dropped, never
// guessed.
import { z } from "zod"
import { DetailBlockSchema } from "../../src/lib/schema"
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
    details: z.array(DetailBlockSchema).optional(),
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
    user: renderPrompt(template, { provider: source.provider, sourceUrl: snapshot.finalUrl }),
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