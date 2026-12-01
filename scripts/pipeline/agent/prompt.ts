import { z } from "zod"
import { loadPrompt, renderPrompt } from "../prompts"
import type { AgentTurnResponse, Observation, ResearchSeed, SourceNote } from "./types"

export const RESEARCH_SYSTEM =
  "You research one scholarship for a free tracker for Pakistani students. Return JSON only. Never invent a value; leave it null when the page does not say."

const DateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "expected YYYY-MM-DD")

const DraftSchema = z
  .object({
    // Deliberately permissive: the session rejects an empty draft explicitly so
    // an unreadable page fails cleanly instead of burning the whole budget.
    title: z.string(),
    provider: z.string().min(1),
    providerType: z.enum(["gov", "university", "foundation", "org"]),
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
        type: z.enum(["fully-funded", "partial", "stipend", "tuition-only", "unknown"]),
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
    details: z.array(z.unknown()).optional(),
    sources: z.array(
      z
        .object({
          url: z.string().min(1),
          title: z.string().nullable(),
          lastVerified: DateStr,
        })
        .strict(),
    ),
  })
  .strict()

const TurnSchema = z
  .object({
    notes: z.string(),
    next: z.discriminatedUnion("action", [
      z
        .object({ action: z.literal("fetch"), url: z.string().min(1), from: z.string().min(1), focus: z.string().optional() })
        .strict(),
      z.object({ action: z.literal("search"), query: z.string().min(1) }).strict(),
      z.object({ action: z.literal("finish") }).strict(),
    ]),
    draft: DraftSchema.optional(),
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
      .optional(),
    sectionSources: z.record(z.string(), z.array(z.string())).optional(),
  })
  .strict()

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
  return parsed.data
}

export interface ResearchRequestInput {
  seed: ResearchSeed
  existingTitle: string | null
  notes: string
  lastObservation: Observation | null
  sources: SourceNote[]
  budget: { turns: number; fetches: number; searches: number }
  spent: { turns: number; fetches: number; searches: number }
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
      budget: `turns ${input.spent.turns}/${input.budget.turns}, fetches ${input.spent.fetches}/${input.budget.fetches}, searches ${input.spent.searches}/${input.budget.searches}`,
    }),
  }
}