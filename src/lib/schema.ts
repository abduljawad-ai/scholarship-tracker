import { z } from "zod"
import {
  CYCLE_STATUSES,
  FUNDING_TYPES,
  PROVIDER_TYPES,
  SOURCE_TYPES,
  STUDY_LEVELS,
  VERIFICATION_STATUSES,
} from "./constants"

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const ISO_DATETIME_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/
const HTTPS_URL_RE = /^https:\/\/\S+$/
const ANY_URL_RE = /^https?:\/\/\S+$/

const DateStr = z.string().regex(DATE_RE, "expected YYYY-MM-DD")
const DateOrNull = z.string().regex(DATE_RE, "expected YYYY-MM-DD").nullable()
const IsoDateTime = z.string().regex(ISO_DATETIME_RE, "expected ISO datetime")
const HttpsUrl = z.string().regex(HTTPS_URL_RE, "expected https URL")
const AnyUrl = z.string().regex(ANY_URL_RE, "expected http(s) URL")

export const TRUST_BANDS = ["verified", "provisional", "third-party", "unverified"] as const
export type TrustBand = (typeof TRUST_BANDS)[number]

export const TrustFactorSchema = z
  .object({
    id: z.string().min(1),
    value: z.number(),
    max: z.number().min(0),
    note: z.string().min(1),
  })
  .strict()

export const TrustSchema = z
  .object({
    score: z.number().min(0).max(100),
    band: z.enum(TRUST_BANDS),
    assessedAt: IsoDateTime,
    factors: z.array(TrustFactorSchema),
  })
  .strict()

export type Trust = z.infer<typeof TrustSchema>

export const DETAIL_BLOCK_TYPES = [
  "heading",
  "paragraph",
  "bullets",
  "key-values",
  "table",
] as const
export type DetailBlockType = (typeof DETAIL_BLOCK_TYPES)[number]

const DetailSourceUrl = z.string().regex(HTTPS_URL_RE, "expected https URL").optional()

export const DetailBlockSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("heading"), heading: z.string().min(1) }).strict(),
  z
    .object({ type: z.literal("paragraph"), heading: z.string().optional(), text: z.string().min(1), quote: z.string().min(1).optional(), sourceUrl: DetailSourceUrl })
    .strict(),
  z
    .object({ type: z.literal("bullets"), heading: z.string().optional(), items: z.array(z.string().min(1)).min(1), ordered: z.boolean().optional(), quote: z.string().min(1).optional(), sourceUrl: DetailSourceUrl })
    .strict(),
  z
    .object({ type: z.literal("key-values"), heading: z.string().optional(), rows: z.array(z.tuple([z.string().min(1), z.string().min(1)])).min(1), quote: z.string().min(1).optional(), sourceUrl: DetailSourceUrl })
    .strict(),
  z
    .object({ type: z.literal("table"), heading: z.string().optional(), columns: z.array(z.string().min(1)).min(1), rows: z.array(z.array(z.string())), quote: z.string().min(1).optional(), sourceUrl: DetailSourceUrl })
    .strict(),
])

export type DetailBlock = z.infer<typeof DetailBlockSchema>

/**
 * A page-level provenance record. Every published program lists the pages it
 * was researched from; the listing shows them behind one disclosure. There is
 * deliberately no per-fact URL and no trust score.
 */
export const ProgramSourceSchema = z
  .object({
    url: HttpsUrl,
    title: z.string().min(1).nullable(),
    lastVerified: DateStr,
  })
  .strict()

export type ProgramSource = z.infer<typeof ProgramSourceSchema>

export const CycleSchema = z
  .object({
    cycleId: z.string().min(1),
    label: z.string().min(1),
    dates: z
      .object({
        opens: DateOrNull,
        deadline: DateOrNull,
        resultsDate: DateOrNull,
        studyStart: DateOrNull,
      })
      .strict(),
    status: z.enum(CYCLE_STATUSES),
    apply: z
      .object({
        url: AnyUrl.nullable(),
        portalName: z.string().nullable(),
        fee: z.string().nullable(),
      })
      .strict(),
    verification: z
      .object({
        deadline: z.enum(VERIFICATION_STATUSES),
        applyUrl: z.enum(VERIFICATION_STATUSES),
        funding: z.enum(VERIFICATION_STATUSES),
        eligibility: z.enum(VERIFICATION_STATUSES),
      })
      .strict(),
    sources: z
      .array(
        z
          .object({
            url: HttpsUrl,
            type: z.enum(SOURCE_TYPES),
            lastVerified: DateStr,
          })
          .strict(),
      )
      .min(1),
    evidence: z
      .array(
        z
          .object({
            field: z.string().min(1),
            quote: z.string().min(1),
            sourceUrl: HttpsUrl,
          })
          .strict(),
      ),
    confidence: z.number().min(0).max(1),
  })
  .strict()

export const ProgramSchema = z
  .object({
    programId: z.string().regex(/^[a-z0-9-]+$/, "expected lowercase slug"),
    title: z.string().min(1),
    provider: z.string().min(1),
    providerType: z.enum(PROVIDER_TYPES),
    country: z.string().min(1),
    officialUrl: HttpsUrl,
    fundedLevels: z.array(z.enum(STUDY_LEVELS)),
    applicantStages: z.array(z.enum(STUDY_LEVELS)),
    fields: z.array(z.string()),
    eligibility: z
      .object({
        nationalities: z.array(z.string()),
        ageMax: z.number().nullable(),
        minDegree: z.enum(STUDY_LEVELS).nullable(),
        minMarks: z.string().nullable(),
        englishTest: z.string().nullable(),
        experienceYears: z.number().nullable(),
        other: z.array(z.string()),
      })
      .strict(),
    funding: z
      .object({
        type: z.enum(FUNDING_TYPES),
        tuitionCovered: z.boolean(),
        monthlyStipend: z.number().nullable(),
        currency: z.string().nullable(),
        otherBenefits: z.array(z.string()),
      })
      .strict(),
    guide: z
      .object({
        steps: z.array(z.string()),
        documents: z.array(z.string()),
        tips: z.array(z.string()),
        timeline: z.array(z.string()),
      })
      .strict(),
    cycles: z.array(CycleSchema).min(1),
    /** Task 1 keeps this optional; Task 3 makes it required. */
    sources: z.array(ProgramSourceSchema).optional(),
    trust: TrustSchema.optional(),
    details: z.array(DetailBlockSchema).optional(),
    firstSeen: IsoDateTime,
    lastUpdated: IsoDateTime,
  })
  .strict()

export const LeadSchema = z
  .object({
    leadId: z.string().regex(/^[a-z0-9-]+$/, "expected lowercase slug"),
    title: z.string().min(1),
    provider: z.string().min(1),
    country: z.string().min(1).nullable(),
    sourceUrl: HttpsUrl,
    foundVia: z.enum([
      "brave",
      "exa",
      "tavily",
      "sitemap",
      "rss",
      "index",
      "wayback-cdx",
      "commoncrawl-cdx",
      "search",
    ]),
    firstSeenAt: IsoDateTime,
    lastChecked: DateStr,
    status: z.enum(["lead", "promoted", "rejected"]),
    rejectionReason: z.string().nullable(),
    trust: TrustSchema,
    evidence: z.array(
      z
        .object({
          field: z.string().min(1),
          quote: z.string().min(1),
          sourceUrl: HttpsUrl,
        })
        .strict(),
    ),
    promotedTo: z.string().regex(/^[a-z0-9-]+$/).nullable().optional(),
  })
  .strict()

export type Cycle = z.infer<typeof CycleSchema>
export type Program = z.infer<typeof ProgramSchema>
export type Lead = z.infer<typeof LeadSchema>

export function parseProgram(input: unknown): Program {
  return ProgramSchema.parse(input)
}

export function parseLead(input: unknown): Lead {
  return LeadSchema.parse(input)
}
