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
})
