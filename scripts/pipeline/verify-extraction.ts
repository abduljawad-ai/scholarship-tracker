// Verification of an extraction: deterministic checks first, then a second
// provider. Extracted from run.ts so discovery can reuse the same gate when it
// auto-publishes a new program.
import { isPlausibleDate, isPlausibleDeadline, quoteSupportsDate } from "./dates"
import type { FetchLike } from "./http"
import { quoteAppearsIn } from "./text"
import { isAllowedApplyUrl } from "./urls"
import { verifyFact, type VerifiableFact } from "./verify"
import type {
  Extraction,
  PageSnapshot,
  PipelineConfig,
  ProviderId,
  Router,
  SourceConfig,
} from "./types"

const DATE_WINDOWS: Record<
  "opens" | "resultsDate" | "studyStart",
  { pastYears: number; futureYears: number }
> = {
  opens: { pastYears: 2, futureYears: 3 },
  resultsDate: { pastYears: 0, futureYears: 4 },
  studyStart: { pastYears: 0, futureYears: 4 },
}

const GUIDE_FIELDS = ["steps", "documents", "tips", "timeline"] as const

export interface VerifiedExtraction {
  extraction: Extraction
  verifiedFields: Set<string>
  guideVerified: boolean
  /** Unique reasons a fact could not be verified. */
  warnings: string[]
}

/**
 * Deterministic checks first, then the second model. A deadline that cannot be
 * supported is removed from the extraction rather than stored as a guess.
 */
export async function verifyExtraction(
  router: Router,
  source: SourceConfig,
  snapshot: PageSnapshot,
  extraction: Extraction,
  extractorProviders: ProviderId[],
  config: PipelineConfig,
  today: string,
  fetchImpl: FetchLike,
): Promise<VerifiedExtraction> {
  const sanitized = structuredClone(extraction)
  const verifiedFields = new Set<string>()
  const warnings = new Set<string>()

  const deadlinePresent = sanitized.cycles.some((cycle) => cycle.dates.deadline !== null)
  if (deadlinePresent) {
    let allVerified = true

    for (const cycle of sanitized.cycles) {
      const value = cycle.dates.deadline
      if (value === null) continue

      const evidence = cycle.evidence.find((item) => item.field === "deadline")
      const deterministic =
        evidence !== undefined &&
        quoteAppearsIn(evidence.quote, snapshot.text) &&
        quoteSupportsDate(evidence.quote, value) &&
        isPlausibleDeadline(value, today) &&
        (cycle.dates.opens === null || value >= cycle.dates.opens)

      if (!deterministic) {
        cycle.dates.deadline = null
        cycle.evidence = cycle.evidence.filter((item) => item.field !== "deadline")
        allVerified = false
        continue
      }

      const fact: VerifiableFact = {
        field: "deadline",
        value,
        quote: evidence.quote,
        sourceUrl: evidence.sourceUrl,
      }
      const result = await verifyFact(
        router,
        fact,
        snapshot,
        extractorProviders,
        config.promptsDir,
        { today },
      )
      if (result.status !== "verified") {
        allVerified = false
        warnings.add(result.reason)
      }
    }

    if (allVerified) verifiedFields.add("deadline")
  }

  const applyPresent = sanitized.cycles.some((cycle) => cycle.apply.url !== null)
  if (applyPresent) {
    let allVerified = true

    for (const cycle of sanitized.cycles) {
      const value = cycle.apply.url
      if (value === null) continue

      const evidence = cycle.evidence.find((item) => item.field === "applyUrl")
      if (
        evidence === undefined ||
        !quoteAppearsIn(evidence.quote, snapshot.text) ||
        !isAllowedApplyUrl(value, source.officialHosts)
      ) {
        allVerified = false
        continue
      }

      const result = await verifyFact(
        router,
        {
          field: "applyUrl",
          value,
          quote: evidence.quote,
          sourceUrl: evidence.sourceUrl,
        },
        snapshot,
        extractorProviders,
        config.promptsDir,
        { officialHosts: source.officialHosts, fetchImpl },
      )
      if (result.status !== "verified") {
        allVerified = false
        warnings.add(result.reason)
      }
    }

    if (allVerified) verifiedFields.add("applyUrl")
  }

  for (const field of ["opens", "resultsDate", "studyStart"] as const) {
    const present = sanitized.cycles.some((cycle) => cycle.dates[field] !== null)
    if (!present) continue

    const allVerified = sanitized.cycles.every((cycle) => {
      const value = cycle.dates[field]
      if (value === null) return true

      const evidence = cycle.evidence.find((item) => item.field === field)
      return (
        evidence !== undefined &&
        quoteAppearsIn(evidence.quote, snapshot.text) &&
        quoteSupportsDate(evidence.quote, value) &&
        isPlausibleDate(value, today, DATE_WINDOWS[field])
      )
    })

    if (allVerified) verifiedFields.add(field)
  }

  let guideVerified = false
  if (sanitized.guide !== null) {
    guideVerified = GUIDE_FIELDS.every((field) => {
      const items = sanitized.guide![field].filter((item) => item.trim().length > 0)
      if (items.length === 0) return true

      return sanitized.cycles.some((cycle) =>
        cycle.evidence.some(
          (evidence) =>
            evidence.field === `guide.${field}` &&
            quoteAppearsIn(evidence.quote, snapshot.text),
        ),
      )
    })
  }

  return { extraction: sanitized, verifiedFields, guideVerified, warnings: [...warnings] }
}
