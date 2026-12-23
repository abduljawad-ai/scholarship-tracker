// The scraper contract. A scraper replaces the extraction model for one
// official site: it reads the same robots-checked pages the engine fetched and
// returns a draft plus the exact page sentences that support it. The engine
// still runs the quote gate and the verifier; a scraper that cannot read a page
// returns null and the model path runs instead.
import type { Observation, ProgramDraft, ResearchSeed, SupportFact } from "../agent/types"
import type { Program } from "../../../src/lib/schema"

export interface ScrapeContext {
  seed: ResearchSeed
  /** Pages the engine already prefetched (official hosts only). */
  pages: Observation[]
  /** Today's date in Pakistan, YYYY-MM-DD. */
  today: string
  existing: Program | null
  /**
   * Robots-checked fetch through the engine's provenance tracker. A scraper
   * uses it for a small, fixed set of section pages on an official host.
   */
  fetch(url: string, from: string): Promise<Observation>
  /** Warnings the engine copies into the run result. */
  warnings: string[]
}

export interface ScrapeResult {
  draft: ProgramDraft
  support: SupportFact[]
}

export interface Scraper {
  id: string
  /** Hostname suffixes this scraper owns, e.g. "hec.gov.pk". */
  hosts: string[]
  /** Exact source ids, when one host carries unrelated pages. */
  sourceIds?: string[]
  scrape(ctx: ScrapeContext): Promise<ScrapeResult | null> | ScrapeResult | null
}

/** A complete draft with every optional family left empty. */
export function makeDraft(input: {
  title: string
  provider: string
  providerType?: ProgramDraft["providerType"]
  country?: string
  fundedLevels?: string[]
  applicantStages?: string[]
  fields?: string[]
  eligibility?: Partial<ProgramDraft["eligibility"]>
  funding?: Partial<ProgramDraft["funding"]>
  guide?: Partial<ProgramDraft["guide"]>
  details?: ProgramDraft["details"]
  cycles: ProgramDraft["cycles"]
}): ProgramDraft {
  return {
    title: input.title,
    provider: input.provider,
    providerType: input.providerType ?? null,
    country: input.country ?? "Pakistan",
    fundedLevels: input.fundedLevels ?? [],
    applicantStages: input.applicantStages ?? [],
    fields: input.fields ?? [],
    eligibility: {
      nationalities: input.eligibility?.nationalities ?? [],
      ageMax: input.eligibility?.ageMax ?? null,
      minDegree: input.eligibility?.minDegree ?? null,
      minMarks: input.eligibility?.minMarks ?? null,
      englishTest: input.eligibility?.englishTest ?? null,
      experienceYears: input.eligibility?.experienceYears ?? null,
      other: input.eligibility?.other ?? [],
    },
    funding: {
      type: input.funding?.type ?? "unknown",
      tuitionCovered: input.funding?.tuitionCovered ?? null,
      monthlyStipend: input.funding?.monthlyStipend ?? null,
      currency: input.funding?.currency ?? null,
      otherBenefits: input.funding?.otherBenefits ?? [],
    },
    guide: {
      steps: input.guide?.steps ?? [],
      documents: input.guide?.documents ?? [],
      tips: input.guide?.tips ?? [],
      timeline: input.guide?.timeline ?? [],
    },
    details: input.details,
    cycles: input.cycles,
    sources: [],
  }
}
