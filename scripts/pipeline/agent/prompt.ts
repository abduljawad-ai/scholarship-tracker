import { z } from "zod"
import type { DetailBlock } from "../../../src/lib/schema"
import { coerceDetailBlocks } from "../../../src/lib/details"
import { renderReferenceText } from "../../../src/lib/render-reference"
import { toJsonSchema } from "../json-schema"
import { loadPrompt, renderPrompt } from "../prompts"
import type {
  AgentTurnResponse,
  Observation,
  ProgramDraft,
  ResearchSeed,
  SearchObservation,
  SourceNote,
} from "./types"

export const RESEARCH_SYSTEM =
  "You research one scholarship for a free tracker for Pakistani students. Return JSON only. Never invent a value; leave it null when the page does not say."

const DateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "expected YYYY-MM-DD")

// A malformed detail block is dropped on its own. It must never reject the
// draft and take the fixed facts (deadline, apply URL, cycles) down with it.
// Unknown shapes are accepted here for the same reason: a model that sends
// null, an object, or an invented block loses the details, not the draft.
const DetailsSchema = z
  .unknown()
  .optional()
  .transform((value): DetailBlock[] | undefined => {
    const kept = coerceDetailBlocks(value)
    return kept.length > 0 ? kept : undefined
  })

const DraftSchema = z
  .object({
    // Deliberately permissive: the session rejects an empty draft explicitly so
    // an unreadable page fails cleanly instead of burning the whole budget.
    // A null title is that explicit empty-draft failure, not a parse error.
    title: z.string().nullable(),
    provider: z.string().min(1),
    // The system prompt tells the model to leave a fact null when the page
    // does not state it. A null enum or boolean is therefore valid output and
    // must not throw away an otherwise good draft.
    providerType: z.enum(["gov", "university", "foundation", "org"]).nullable(),
    country: z.string().min(1),
    fundedLevels: z.array(z.string()),
    applicantStages: z.array(z.string()),
    fields: z.array(z.string()),
    eligibility: z
      .object({
        nationalities: z.array(z.string()),
        ageMax: z.number().nullable(),
        minDegree: z.string().nullable(),
        minMarks: z.string().nullable(),
        englishTest: z.string().nullable(),
        experienceYears: z.number().nullable(),
        other: z.array(z.string()),
      })
      .strict(),
    funding: z
      .object({
        type: z.enum(["fully-funded", "stipend", "tuition", "partial", "unknown"]).nullable(),
        tuitionCovered: z.boolean().nullable(),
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
    cycles: z
      .array(
        z
          .object({
            label: z.string().nullable(),
            status: z.enum(["open", "upcoming", "closed"]).nullable(),
            dates: z
              .object({
                opens: DateStr.nullable(),
                deadline: DateStr.nullable(),
                resultsDate: DateStr.nullable(),
                studyStart: DateStr.nullable(),
              })
              .strict(),
            apply: z
              .object({
                url: z.string().nullable(),
                portalName: z.string().nullable(),
                fee: z.string().nullable(),
              })
              .strict(),
          })
          .strict(),
      ),
    details: DetailsSchema,
    // The session rebuilds `sources` from the pages it actually read, so the
    // model may send strings, objects, or nothing here.
    sources: z.array(z.unknown()).nullable().optional(),
  })
  .strict()

const TurnSchema = z
  .object({
    notes: z.string(),
    next: z.discriminatedUnion("action", [
      z
        .object({
          action: z.literal("fetch"),
          url: z.string().min(1),
          from: z.string().min(1).nullable().optional(),
          focus: z.string().nullable().optional(),
        })
        .strict(),
      z.object({ action: z.literal("search"), query: z.string().min(1) }).strict(),
      z.object({ action: z.literal("finish") }).strict(),
    ]),
    // Models commonly send null for "not applicable". Accept it and normalise.
    draft: DraftSchema.nullable().optional(),
    support: z
      .array(
        z
          .object({
            field: z.string().min(1),
            value: z.unknown(),
            sourceUrl: z.string().min(1),
            quote: z.string().min(1),
          })
          .strict(),
      )
      .nullable()
      .optional(),
  })
  .strict()

/** The schema Gemini constrains the research and finalize replies to. */
export const TURN_RESPONSE_SCHEMA = toJsonSchema(TurnSchema)

export function parseAgentTurn(text: string): AgentTurnResponse {
  const cleaned = text.replace(/```(?:json)?/gi, "").trim()
  const start = cleaned.search(/[[{]/)
  const end = Math.max(cleaned.lastIndexOf("}"), cleaned.lastIndexOf("]"))
  if (start === -1 || end <= start) {
    throw new Error("No JSON object found in the agent output")
  }
  let raw: unknown
  try {
    raw = JSON.parse(cleaned.slice(start, end + 1))
  } catch (err) {
    throw new Error(`Invalid JSON from the agent: ${err instanceof Error ? err.message : String(err)}`)
  }
  const parsed = TurnSchema.safeParse(raw)
  if (!parsed.success) {
    throw new Error(`Agent schema violation: ${parsed.error.message}`)
  }
  const data = parsed.data
  return {
    notes: data.notes,
    next:
      data.next.action === "fetch"
        ? {
            action: "fetch",
            url: data.next.url,
            from: data.next.from ?? undefined,
            focus: data.next.focus ?? undefined,
          }
        : data.next,
    // The session replaces `sources` with the pages it actually read.
    draft: data.draft ? ({ ...data.draft, sources: [] } as ProgramDraft) : undefined,
    support: data.support ?? undefined,
  }
}

export interface ResearchRequestInput {
  seed: ResearchSeed
  existingTitle: string | null
  notes: string
  lastObservation: Observation | null
  lastSearch: { query: string; hits: SearchObservation[] } | null
  sources: SourceNote[]
  budget: { turns: number; fetches: number; searches: number }
  spent: { turns: number; fetches: number; searches: number }
  /** True on the harness's last useful turn: the model must return finish. */
  mustFinish?: boolean
  /** Why the previous reply was rejected, so the model can correct it. */
  lastError?: string | null
  /** Replace the "turns x/y" budget line (the single-pass and repair turns). */
  budgetNote?: string
  promptsDir: string
}

export function buildResearchRequest(input: ResearchRequestInput): {
  system: string
  user: string
} {
  const template = loadPrompt("agent-research", input.promptsDir)
  return {
    system: RESEARCH_SYSTEM,
    user: renderPrompt(template, {
      seedId: input.seed.seedId,
      title: input.seed.title,
      provider: input.seed.provider,
      country: input.seed.country ?? "Not confirmed",
      officialUrl: input.seed.officialUrl,
      officialHosts: input.seed.officialHosts.join(", "),
      existingTitle: input.existingTitle ?? "none",
      notes: input.notes || "(none yet)",
      lastError: input.lastError ?? "(none)",
      observation: input.lastObservation
        ? [
            `URL: ${input.lastObservation.finalUrl}`,
            `Status: ${input.lastObservation.status}`,
            `Title: ${input.lastObservation.title ?? "(none)"}`,
            `Truncated: ${input.lastObservation.truncated}`,
            "Text:",
            input.lastObservation.text,
          ].join("\n")
        : "(no page read yet)",
      sources: input.sources.length
        ? input.sources.map((note) => `- ${note.url} (${note.class})`).join("\n")
        : "(none yet)",
      searchResults: input.lastSearch
        ? input.lastSearch.hits.length
          ? input.lastSearch.hits
              .map(
                (hit) =>
                  `- ${hit.url} (${hit.allowed ? "official host" : "external"}, ${hit.fetchable ? "fetchable" : "not fetchable"})\n  ${hit.title}: ${hit.snippet}`,
              )
              .join("\n")
          : `(no results for "${input.lastSearch.query}")`
        : "(no search yet)",
      budget: `turns ${input.spent.turns}/${input.budget.turns}, fetches ${input.spent.fetches}/${input.budget.fetches}, searches ${input.spent.searches}/${input.budget.searches}${
        input.mustFinish
          ? " — LAST TURN: reply with action finish and the best draft you can from the pages already read"
          : ""
      }`,
      renderReference: renderReferenceText(),
    }),
  }
}

export interface FinalizeRequestInput {
  seed: ResearchSeed
  existingTitle: string | null
  notes: string
  /** Compact excerpts from the pages this session read. */
  evidence: string
  /** Numbered candidate date sentences, verbatim, one group per page. */
  shortlist?: string
  budget: { turns: number; fetches: number; searches: number }
  spent: { turns: number; fetches: number; searches: number }
  /** Why the previous reply was rejected, so the model can correct it. */
  lastError?: string | null
  /** Replace the "turns x/y" budget line (the single-pass and repair turns). */
  budgetNote?: string
  promptsDir: string
}

export const FINALIZE_SYSTEM =
  "You turn research notes into one scholarship draft. Return JSON only. Quote only from the page excerpts; never invent a value."

/** The finalize turn: no tools, only the draft and its support. */
export function buildFinalizeRequest(input: FinalizeRequestInput): {
  system: string
  user: string
} {
  const template = loadPrompt("agent-finalize", input.promptsDir)
  return {
    system: FINALIZE_SYSTEM,
    user: renderPrompt(template, {
      title: input.seed.title,
      provider: input.seed.provider,
      country: input.seed.country ?? "Not confirmed",
      officialUrl: input.seed.officialUrl,
      officialHosts: input.seed.officialHosts.join(", "),
      existingTitle: input.existingTitle ?? "none",
      notes: input.notes || "(none yet)",
      evidence: input.evidence || "(no page was read; return an empty draft with one upcoming cycle)",
      shortlist: input.shortlist || "(no candidate date sentence on the pages read)",
      lastError: input.lastError ?? "(none)",
      budget:
        input.budgetNote ??
        `turns ${input.spent.turns}/${input.budget.turns}, fetches ${input.spent.fetches}/${input.budget.fetches}, searches ${input.spent.searches}/${input.budget.searches}`,
      renderReference: renderReferenceText(),
    }),
  }
}