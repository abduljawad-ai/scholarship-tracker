import { describe, expect, test } from "vitest"
import { migrateProgram } from "../../scripts/pipeline/migrate-data-v2"

const old = {
  programId: "chevening-pakistan",
  title: "Chevening Pakistan",
  // ...minimum valid old program fields...
  cycles: [
    {
      cycleId: "2026",
      sources: [
        {
          url: "https://www.chevening.org/scholarship/pakistan/",
          type: "official-page",
          lastVerified: "2026-11-20",
        },
        {
          url: "https://www.chevening.org/scholarship/pakistan/",
          type: "official-page",
          lastVerified: "2026-11-29",
        },
        {
          url: "https://www.chevening.org/scholarships/",
          type: "official-page",
          lastVerified: "2026-11-21",
        },
      ],
    },
  ],
}

describe("migrateProgram", () => {
  test("collects and dedupes cycle sources into the program source list", () => {
    const migrated = migrateProgram(old, ["chevening.org"], "2026-12-01")
    expect(migrated.sources).toEqual([
      {
        url: "https://www.chevening.org/scholarship/pakistan/",
        title: null,
        lastVerified: "2026-11-29",
      },
      {
        url: "https://www.chevening.org/scholarships/",
        title: null,
        lastVerified: "2026-11-21",
      },
    ])
  })

  test("is idempotent", () => {
    const once = migrateProgram(old, ["chevening.org"], "2026-12-01")
    expect(migrateProgram(once, ["chevening.org"], "2026-12-01")).toEqual(once)
  })

  test("falls back to officialUrl when there are no cycle sources", () => {
    const migrated = migrateProgram(
      { programId: "x", officialUrl: "https://x.org/scholarship", cycles: [] },
      [],
      "2026-12-01",
    )
    expect(migrated.sources).toEqual([
      { url: "https://x.org/scholarship", title: null, lastVerified: "2026-12-01" },
    ])
  })

  test("strips trust, verification, evidence and confidence", () => {
    const migrated = migrateProgram(
      {
        ...old,
        trust: { score: 80, band: "verified" },
        cycles: [
          {
            cycleId: "2026",
            verification: { deadline: "verified" },
            sources: [],
            evidence: [{ field: "deadline", quote: "x", sourceUrl: "https://www.chevening.org/x" }],
            confidence: 1,
          },
        ],
      },
      ["chevening.org"],
      "2026-12-01",
    ) as unknown as Record<string, unknown>
    expect(migrated.trust).toBeUndefined()
    const cycle = (migrated.cycles as Record<string, unknown>[])[0]!
    expect(cycle.verification).toBeUndefined()
    expect(cycle.evidence).toBeUndefined()
    expect(cycle.confidence).toBeUndefined()
  })

  test("a provisional date with no official-host evidence becomes null", () => {
    const migrated = migrateProgram(
      {
        programId: "x",
        officialUrl: "https://x.org/scholarship",
        cycles: [
          {
            cycleId: "2026",
            dates: { opens: null, deadline: "2027-11-03", resultsDate: null, studyStart: null },
            status: "upcoming",
            apply: { url: "https://x.org/apply", portalName: null, fee: null },
            verification: { deadline: "provisional", applyUrl: "provisional" },
            sources: [],
            evidence: [{ field: "deadline", quote: "x", sourceUrl: "https://blog.example.net/x" }],
            confidence: 0.5,
          },
        ],
      },
      ["x.org"],
      "2026-12-01",
    )
    const cycle = migrated.cycles[0]!
    expect(cycle.dates.deadline).toBeNull()
    expect(cycle.apply.url).toBeNull()
  })

  test("a provisional date with an official-host evidence URL survives", () => {
    const migrated = migrateProgram(
      {
        programId: "x",
        officialUrl: "https://x.org/scholarship",
        cycles: [
          {
            cycleId: "2026",
            dates: { opens: null, deadline: "2027-11-03", resultsDate: null, studyStart: null },
            status: "upcoming",
            apply: { url: null, portalName: null, fee: null },
            verification: { deadline: "provisional" },
            sources: [],
            evidence: [{ field: "deadline", quote: "x", sourceUrl: "https://www.x.org/apply" }],
            confidence: 0.5,
          },
        ],
      },
      ["x.org"],
      "2026-12-01",
    )
    expect(migrated.cycles[0]!.dates.deadline).toBe("2027-11-03")
  })

  test("a verified date survives even with no evidence", () => {
    const migrated = migrateProgram(
      {
        programId: "x",
        officialUrl: "https://x.org/scholarship",
        cycles: [
          {
            cycleId: "2026",
            dates: { opens: null, deadline: "2027-11-03", resultsDate: null, studyStart: null },
            status: "upcoming",
            apply: { url: null, portalName: null, fee: null },
            verification: { deadline: "verified" },
            sources: [],
            evidence: [],
            confidence: 1,
          },
        ],
      },
      [],
      "2026-12-01",
    )
    expect(migrated.cycles[0]!.dates.deadline).toBe("2027-11-03")
  })

  test("strips trust and evidence from a lead", () => {
    const migrated = migrateProgram(
      {
        programId: "x",
        officialUrl: "https://x.org/scholarship",
        cycles: [],
        trust: { score: 10, band: "unverified" },
      },
      [],
      "2026-12-01",
    ) as unknown as Record<string, unknown>
    expect(migrated.trust).toBeUndefined()
  })
})
