// Verification of an extraction: deterministic checks first, then a second
// provider. Extracted from run.ts so discovery can reuse the same gate when it
// auto-publishes a new program.
import { isPlausibleDate, isPlausibleDeadline, quoteSupportsDate } from "./dates"
import type { FetchLike } from "./http"
import { quoteAppearsIn } from "./text"
import { isAllowedApplyUrl } from "./urls"
import { verifyFacts, type VerifyFactInput } from "./verify-batch"
import type { VerifiableFact } from "./verify"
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
  let deadlineAllVerified = true
  const deadlineFacts: VerifyFactInput[] = []
  if (deadlinePresent) {
    sanitized.cycles.forEach((cycle, index) => {
      const value = cycle.dates.deadline
      if (value === null) return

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
        deadlineAllVerified = false
        return
      }

      const fact: VerifiableFact = {
        field: "deadline",
        value,
        quote: evidence.quote,
        sourceUrl: evidence.sourceUrl,
      }
      deadlineFacts.push({ id: `deadline-${index}`, fact })
    })
  }

  const applyPresent = sanitized.cycles.some((cycle) => cycle.apply.url !== null)
  let applyAllVerified = true
  const applyFacts: VerifyFactInput[] = []
  if (applyPresent) {
    sanitized.cycles.forEach((cycle, index) => {
      const value = cycle.apply.url
      if (value === null) return

      const evidence = cycle.evidence.find((item) => item.field === "applyUrl")
      if (
        evidence === undefined ||
        !quoteAppearsIn(evidence.quote, snapshot.text) ||
        !isAllowedApplyUrl(value, source.officialHosts)
      ) {
        applyAllVerified = false
        return
      }

      applyFacts.push({
        id: `applyUrl-${index}`,
        fact: {
          field: "applyUrl",
          value,
          quote: evidence.quote,
          sourceUrl: evidence.sourceUrl,
        },
      })
    })
  }

  // One extraction, one verifier call: deadlines and apply links go together.
  const collected = [...deadlineFacts, ...applyFacts]
  if (collected.length > 0) {
    const results = await verifyFacts(
      router,
      collected,
      snapshot,
      extractorProviders,
      config.promptsDir,
      { today, officialHosts: source.officialHosts, fetchImpl },
    )

    for (const item of deadlineFacts) {
      const result = results.get(item.id)
      if (!result || result.status !== "verified") {
        deadlineAllVerified = false
        if (result) warnings.add(result.reason)
      }
    }
    for (const item of applyFacts) {
      const result = results.get(item.id)
      if (!result || result.status !== "verified") {
        applyAllVerified = false
        if (result) warnings.add(result.reason)
      }
    }
  }

  if (deadlinePresent && deadlineAllVerified) verifiedFields.add("deadline")
  if (applyPresent && applyAllVerified) verifiedFields.add("applyUrl")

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
