// Vision extraction: read a scholarship from an image (poster, screenshot,
// scanned notice, or a scanned PDF page) and return the same Extraction schema
// the text path produces.
//
// The trust model differs from the text path in one documented way: an image
// has no source text to quote against, so an evidence `quote` is the model's
// transcription of what the image shows. That transcription is accepted only
// when (a) it is internally consistent, (b) every date is plausible, and (c) a
// second vision model reads the same value from the same image. A fact that
// fails any of these is dropped, never guessed. The published evidence is
// labelled as a transcription so the site never presents it as a text quote.
import { z } from "zod"
import { DetailBlockSchema } from "../../src/lib/schema"
import { isPlausibleDate, isPlausibleDeadline } from "./dates"
import { loadPrompt, renderPrompt } from "./prompts"
import type {
  AiRequest,
  EvidenceFact,
  Extraction,
  PageSnapshot,
  ProviderId,
  Router,
  SourceConfig,
} from "./types"

const IsoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "expected YYYY-MM-DD")

const EvidenceSchema = z
  .object({
    field: z.string().min(1),
    quote: z.string().min(1),
    sourceUrl: z.string().min(1),
  })
  .strict()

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
    evidence: z.array(EvidenceSchema),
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

const VerificationSchema = z
  .object({
    agreed: z.boolean(),
    quote: z.string().min(1).nullable(),
    reason: z.string().min(1),
  })
  .strict()

const EXTRACT_IMAGE_SYSTEM =
  "You extract scholarship facts from one image. Return JSON only. Never invent or infer a value."
const VERIFY_IMAGE_SYSTEM =
  "You verify one extracted fact against one image. Return JSON only. Never use outside knowledge."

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
  /** Fields whose transcription a second vision model confirmed. */
  verifiedFields: Set<string>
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

function buildImageVerifyRequest(
  fact: { field: string; value: string; quote: string; sourceUrl: string },
  snapshot: PageSnapshot,
  promptsDir: string,
): AiRequest {
  const template = loadPrompt("verify-image", promptsDir)
  return {
    task: "verify-image",
    system: VERIFY_IMAGE_SYSTEM,
    user: renderPrompt(template, {
      field: fact.field,
      value: fact.value,
      quote: fact.quote,
      sourceUrl: fact.sourceUrl,
    }),
    temperature: 0,
    maxOutputTokens: 1024,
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
  return parsed.data
}

function parseVerification(text: string): { agreed: boolean; quote: string | null; reason: string } {
  const cleaned = text.replace(/```(?:json)?/gi, "").trim()
  const start = cleaned.indexOf("{")
  const end = cleaned.lastIndexOf("}")
  if (start === -1 || end <= start) {
    throw new ImageExtractionError("No JSON object found in the verifier output")
  }
  let raw: unknown
  try {
    raw = JSON.parse(cleaned.slice(start, end + 1))
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    throw new ImageExtractionError(`Invalid JSON from the verifier: ${message}`)
  }
  const parsed = VerificationSchema.safeParse(raw)
  if (!parsed.success) {
    throw new ImageExtractionError(`Verifier schema violation: ${parsed.error.message}`)
  }
  return parsed.data
}

const DATE_WINDOWS: Record<"opens" | "resultsDate" | "studyStart", { pastYears: number; futureYears: number }> = {
  opens: { pastYears: 2, futureYears: 3 },
  resultsDate: { pastYears: 0, futureYears: 4 },
  studyStart: { pastYears: 0, futureYears: 4 },
}

/**
 * Drop any date the image does not plausibly support. Unlike the text path
 * there is no page text to re-find the quote in, so plausibility + a second
 * vision read are the whole gate.
 */
function sanitizeDates(extraction: Extraction, today: string, warnings: Set<string>): void {
  for (const cycle of extraction.cycles) {
    const deadline = cycle.dates.deadline
    if (deadline !== null && !isPlausibleDeadline(deadline, today)) {
      cycle.dates.deadline = null
      cycle.evidence = cycle.evidence.filter((item) => item.field !== "deadline")
      warnings.add(`Dropped implausible deadline ${deadline} read from the image`)
    }
    for (const field of ["opens", "resultsDate", "studyStart"] as const) {
      const value = cycle.dates[field]
      if (value === null) continue
      if (!isPlausibleDate(value, today, DATE_WINDOWS[field])) {
        cycle.dates[field] = null
        cycle.evidence = cycle.evidence.filter((item) => item.field !== field)
        warnings.add(`Dropped implausible ${field} ${value} read from the image`)
      }
    }
    // An apply URL must be https; the host allow-list is checked by the caller's
    // merge/verify path, but a non-https URL never survives here.
    if (cycle.apply.url !== null && !cycle.apply.url.startsWith("https://")) {
      cycle.apply.url = null
      cycle.evidence = cycle.evidence.filter((item) => item.field !== "applyUrl")
      warnings.add("Dropped a non-HTTPS apply URL read from the image")
    }
  }
}

/**
 * Extract from an image, then confirm each claimed core field with a second
 * vision model. Returns the extraction, the fields a second model agreed on,
 * and any warnings. Never throws on a single failed fact — it stays unverified.
 */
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
  let extraction = parseExtraction(first.text)
  sanitizeDates(extraction, today, warnings)

  const verifiedFields = new Set<string>()
  const extractionProviders = new Set<ProviderId>([first.providerId])

  if (extraction.pageKind !== "program" || extraction.cycles.length === 0) {
    return {
      extraction,
      providerId: first.providerId,
      providerIds: [first.providerId],
      verifiedFields,
      warnings: [...warnings],
    }
  }

  // Confirm each distinct claimed core field with a second vision provider.
  const claimed = new Map<string, { field: string; value: string; quote: string; sourceUrl: string }>()
  for (const cycle of extraction.cycles) {
    if (cycle.dates.deadline !== null) {
      const ev = cycle.evidence.find((item) => item.field === "deadline")
      if (ev) claimed.set("deadline", { field: "deadline", value: cycle.dates.deadline, quote: ev.quote, sourceUrl: ev.sourceUrl })
    }
    if (cycle.apply.url !== null) {
      const ev = cycle.evidence.find((item) => item.field === "applyUrl")
      if (ev) claimed.set("applyUrl", { field: "applyUrl", value: cycle.apply.url, quote: ev.quote, sourceUrl: ev.sourceUrl })
    }
  }

  const excluded = [...extractionProviders]
  if (router.available("verify-image", excluded).length === 0) {
    warnings.add("No second vision provider is available to confirm the image facts")
  } else {
    for (const [field, fact] of claimed) {
      try {
        const response = await router.complete(buildImageVerifyRequest(fact, snapshot, promptsDir), {
          exclude: excluded,
        })
        extractionProviders.add(response.providerId)
        const verification = parseVerification(response.text)
        if (verification.agreed && verification.quote !== null && verification.quote.trim().length > 0) {
          verifiedFields.add(field)
        } else {
          warnings.add(`A second vision model did not confirm the ${field} read from the image`)
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err)
        warnings.add(`The second vision provider failed to confirm the ${field}: ${message}`)
      }
    }
  }

  return {
    extraction,
    providerId: first.providerId,
    providerIds: [...extractionProviders],
    verifiedFields,
    warnings: [...warnings],
  }
}

/**
 * A field is publishable from an image only when a second vision model agreed.
 * Re-exported so the caller does not need to know the internal shape.
 */
export function imageFieldVerified(result: ImageExtractionResult, field: string): boolean {
  return result.verifiedFields.has(field)
}

export type { EvidenceFact }