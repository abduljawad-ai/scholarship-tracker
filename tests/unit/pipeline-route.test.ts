import { existsSync, mkdtempSync, readFileSync, readdirSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { expect, test } from "vitest"
import { loadConfig } from "../../scripts/pipeline/config"
import type { FetchLike } from "../../scripts/pipeline/http"
import { routeCandidates } from "../../scripts/pipeline/route"
import type { Candidate, PageSnapshot, Router, SourceConfig } from "../../scripts/pipeline/types"

const NOW = new Date("2026-11-29T08:00:00.000Z")
const TODAY = "2026-11-29"
const PAGE_URL = "https://www.example.edu/scholarships/2027"
const PAGE_TEXT = [
  "Applications for the 2027 intake close on 3 November 2027.",
  "Apply at https://www.example.edu/apply before the deadline.",
  "Documents: two reference letters and a transcript.",
].join("\n")

const SOURCE: SourceConfig = {
  sourceId: "example",
  programId: null,
  provider: "Example University",
  officialHosts: ["example.edu"],
  pageUrls: [PAGE_URL],
  indexUrls: [],
  discovery: true,
  archived: false,
  mode: "extract",
}

const PAGE: PageSnapshot = {
  url: PAGE_URL,
  finalUrl: PAGE_URL,
  status: 200,
  contentType: "text/html",
  hash: "hash",
  text: PAGE_TEXT,
  html: `<html><body>${PAGE_TEXT}</body></html>`,
}

const EXTRACTION = {
  pageKind: "program",
  cycles: [
    {
      label: "2027 intake",
      status: null,
      dates: { opens: null, deadline: "2027-11-03", resultsDate: null, studyStart: null },
      apply: { url: "https://www.example.edu/apply", portalName: null, fee: null },
      evidence: [
        {
          field: "deadline",
          quote: "Applications for the 2027 intake close on 3 November 2027.",
          sourceUrl: PAGE_URL,
        },
        {
          field: "applyUrl",
          quote: "Apply at https://www.example.edu/apply before the deadline.",
          sourceUrl: PAGE_URL,
        },
        {
          field: "guide.documents",
          quote: "Documents: two reference letters and a transcript.",
          sourceUrl: PAGE_URL,
        },
      ],
    },
  ],
  guide: {
    steps: [],
    documents: ["Two reference letters and a transcript"],
    tips: [],
    timeline: [],
  },
}

function routerMock(extraction: unknown = EXTRACTION): Router {
  return {
    available: (task) => (task === "verify" ? ["gemini"] : ["groq"]),
    complete: async (request) => {
      if (request.task === "extract" || request.task === "extract-long") {
        return { text: JSON.stringify(extraction), providerId: "groq", model: "test" }
      }
      // The verifier must return an exact sentence from the page. Pick the one
      // that supports the field under review.
      const quote = request.user.includes("Field: applyUrl")
        ? "Apply at https://www.example.edu/apply before the deadline."
        : "Applications for the 2027 intake close on 3 November 2027."
      return {
        text: JSON.stringify({ agreed: true, quote, reason: "The page agrees" }),
        providerId: "gemini",
        model: "test",
      }
    },
  }
}

function fetchMock(): FetchLike {
  return async (_url, init) => {
    if (init?.method === "HEAD" || init?.method === "GET") {
      return new Response(null, { status: 200, headers: { "content-type": "text/html" } })
    }
    return new Response(PAGE_TEXT, { status: 200, headers: { "content-type": "text/html" } })
  }
}

function workspace() {
  const root = mkdtempSync(path.join(tmpdir(), "route-"))
  const config = loadConfig({}, root)
  config.promptsDir = path.resolve("pipeline/prompts")
  return { root, config }
}

function candidate(overrides: Partial<Candidate> = {}): Candidate {
  return {
    candidateId: "example-scholarship-2027",
    title: "Example Scholarship 2027",
    provider: "Example University",
    country: "Pakistan",
    officialUrl: PAGE_URL,
    deadline: "2027-11-03",
    applyUrl: "https://www.example.edu/apply",
    evidence: [
      { field: "deadline", quote: "Applications for the 2027 intake close on 3 November 2027.", sourceUrl: PAGE_URL },
    ],
    sourceId: "search",
    discoveredAt: NOW.toISOString(),
    status: "pending-review",
    discoveredVia: "search",
    firstSeenAt: NOW.toISOString(),
    ...overrides,
  }
}

test("an official page with quotes and a second verifier publishes a program", async () => {
  const { config } = workspace()
  const result = await routeCandidates({
    config,
    router: routerMock(),
    now: NOW,
    today: TODAY,
    fetchImpl: fetchMock(),
    programs: new Map(),
    leads: [],
    candidates: [candidate()],
    pages: new Map([[PAGE_URL, PAGE]]),
    registrySources: [SOURCE],
  })

  expect(result.errors).toEqual([])
  expect(result.programs).toHaveLength(1)
  const program = result.programs[0]!
  expect(program.trust?.band).toBe("verified")
  expect(program.trust?.score).toBe(80)
  expect(program.fundedLevels).toEqual([])
  expect(program.funding.type).toBe("unknown")
  expect(result.candidates[0]?.status).toBe("published")
  expect(existsSync(path.join(config.dataDir, `${program.programId}.json`))).toBe(true)

  const saved = JSON.parse(readFileSync(path.join(config.dataDir, `${program.programId}.json`), "utf8"))
  expect(saved.trust.band).toBe("verified")
})

test("a third-party report becomes a lead and never a program", async () => {
  const { config } = workspace()
  const result = await routeCandidates({
    config,
    router: routerMock(),
    now: NOW,
    today: TODAY,
    fetchImpl: fetchMock(),
    programs: new Map(),
    leads: [],
    candidates: [
      candidate({
        candidateId: "dawn-report",
        title: "New scholarship announced",
        provider: "Dawn",
        officialUrl: "https://www.dawn.com/news/scholarship",
        deadline: null,
        applyUrl: null,
        evidence: [
          { field: "title", quote: "New scholarship announced", sourceUrl: "https://www.dawn.com/news/scholarship" },
        ],
      }),
    ],
    pages: new Map(),
    registrySources: [SOURCE],
  })

  expect(result.programs).toEqual([])
  expect(result.leads).toHaveLength(1)
  expect(result.leads[0]?.status).toBe("lead")
  expect(result.leads[0]?.trust.band).toBe("unverified")
  expect(result.candidates[0]?.status).toBe("lead")
  expect(existsSync(path.join(config.leadsDir, `${result.leads[0]!.leadId}.json`))).toBe(true)
  expect(
    existsSync(config.dataDir)
      ? readdirSync(config.dataDir).filter((name) => name.endsWith(".json"))
      : [],
  ).toEqual([])
})

test("an aggregator is rejected and writes nothing", async () => {
  const { config } = workspace()
  const result = await routeCandidates({
    config,
    router: routerMock(),
    now: NOW,
    today: TODAY,
    fetchImpl: fetchMock(),
    programs: new Map(),
    leads: [],
    candidates: [
      candidate({
        candidateId: "aggregator",
        title: "Scholarship list",
        provider: "Aggregator",
        officialUrl: "https://www.scholarships.com/example",
      }),
    ],
    pages: new Map(),
    registrySources: [SOURCE],
  })

  expect(result.programs).toEqual([])
  expect(result.leads).toEqual([])
  expect(result.candidates[0]?.status).toBe("rejected")
  expect(existsSync(config.dataDir)).toBe(false)
  expect(existsSync(config.leadsDir)).toBe(false)
})

test("an existing program URL is not published twice", async () => {
  const { config } = workspace()
  const existing = {
    programId: "existing",
    title: "Existing",
    provider: "Example",
    providerType: "gov" as const,
    country: "Pakistan",
    officialUrl: PAGE_URL,
    fundedLevels: [],
    applicantStages: [],
    fields: [],
    eligibility: {
      nationalities: [],
      ageMax: null,
      minDegree: null,
      minMarks: null,
      englishTest: null,
      experienceYears: null,
      other: [],
    },
    funding: {
      type: "unknown" as const,
      tuitionCovered: false,
      monthlyStipend: null,
      currency: null,
      otherBenefits: [],
    },
    guide: { steps: [], documents: [], tips: [], timeline: [] },
    cycles: [],
    firstSeen: NOW.toISOString(),
    lastUpdated: NOW.toISOString(),
  }

  const result = await routeCandidates({
    config,
    router: routerMock(),
    now: NOW,
    today: TODAY,
    fetchImpl: fetchMock(),
    programs: new Map([[existing.programId, existing as never]]),
    leads: [],
    candidates: [candidate()],
    pages: new Map([[PAGE_URL, PAGE]]),
    registrySources: [SOURCE],
  })

  expect(result.programs).toEqual([])
  expect(result.candidates[0]?.status).toBe("published")
  expect(result.routed[0]?.destination).toBe("existing")
})
