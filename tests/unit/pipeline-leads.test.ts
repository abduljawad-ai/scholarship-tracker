import { existsSync, mkdtempSync, readFileSync, readdirSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { expect, test } from "vitest"
import { leadIdFor, loadLeadsFrom, promoteLead, upsertLead, writeLeadFile } from "../../scripts/pipeline/leads"
import { visibleLeads } from "../../src/lib/leads"
import type { Lead } from "../../src/lib/schema"

function lead(overrides: Partial<Lead> = {}): Lead {
  return {
    leadId: "example-scholarship-example-university",
    title: "Example Scholarship",
    provider: "Example University",
    country: "Pakistan",
    sourceUrl: "https://www.example.edu/scholarships/2027",
    foundVia: "brave",
    firstSeenAt: "2026-11-29T08:00:00.000Z",
    lastChecked: "2026-11-29",
    status: "lead",
    rejectionReason: null,
    trust: {
      score: 42,
      band: "third-party",
      assessedAt: "2026-11-29T08:00:00.000Z",
      factors: [],
    },
    evidence: [],
    promotedTo: null,
    ...overrides,
  }
}

test("a lead round-trips through its own directory", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "leads-"))
  writeLeadFile(lead(), dir)

  const loaded = loadLeadsFrom(dir)
  expect(loaded).toHaveLength(1)
  expect(loaded[0]?.leadId).toBe("example-scholarship-example-university")
  expect(loaded[0]?.trust.band).toBe("third-party")

  const raw = JSON.parse(
    readFileSync(path.join(dir, "example-scholarship-example-university.json"), "utf8"),
  )
  expect(raw.deadline).toBeUndefined()
  expect(raw.applyUrl).toBeUndefined()
  expect(readdirSync(dir).some((name) => name.endsWith(".tmp"))).toBe(false)
})

test("a lead cannot carry a deadline or an apply URL", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "leads-"))
  expect(() =>
    writeLeadFile({ ...lead(), deadline: "2027-03-03" } as unknown as Lead, dir),
  ).toThrow()
  expect(() =>
    writeLeadFile({ ...lead(), applyUrl: "https://www.example.edu/apply" } as unknown as Lead, dir),
  ).toThrow()
  expect(existsSync(path.join(dir, "example-scholarship-example-university.json"))).toBe(false)
})

test("lead ids stay unique and stable", () => {
  const first = leadIdFor("Example Scholarship", "Example University", [])
  expect(first).toBe("example-scholarship-example-university")
  expect(leadIdFor("Example Scholarship", "Example University", [first])).toBe(
    "example-scholarship-example-university-2",
  )
  expect(leadIdFor("!!!", "???", [])).toBe("lead")
})

test("upsert replaces by id and preserves the rest of the trail", () => {
  const one = lead({ leadId: "one" })
  const two = lead({ leadId: "two", title: "Second" })
  const updated = lead({ leadId: "one", status: "promoted", promotedTo: "example-scholarship" })

  const next = upsertLead([one, two], updated)
  expect(next).toHaveLength(2)
  expect(next.find((item) => item.leadId === "one")?.status).toBe("promoted")
  expect(next.find((item) => item.leadId === "two")?.title).toBe("Second")
})

test("promotion points the lead at its program and clears a rejection", () => {
  const promoted = promoteLead(
    lead({ status: "rejected", rejectionReason: "Trust route rejected" }),
    "example-scholarship",
    "2026-12-01",
  )

  expect(promoted.status).toBe("promoted")
  expect(promoted.promotedTo).toBe("example-scholarship")
  expect(promoted.rejectionReason).toBeNull()
  expect(promoted.lastChecked).toBe("2026-12-01")
})

test("the public shelf hides promoted and rejected leads, newest first", () => {
  const visible = visibleLeads([
    lead({ leadId: "old", firstSeenAt: "2026-11-01T00:00:00.000Z" }),
    lead({ leadId: "promoted", status: "promoted", promotedTo: "example-scholarship" }),
    lead({ leadId: "new", firstSeenAt: "2026-11-28T00:00:00.000Z" }),
    lead({ leadId: "rejected", status: "rejected" }),
  ])

  expect(visible.map((item) => item.leadId)).toEqual(["new", "old"])
})
