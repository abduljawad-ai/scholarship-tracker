import { expect, test } from "vitest"
import {
  assessTrust,
  bandForScore,
  classifyHost,
  isOfficialHost,
  weakerBand,
  type TrustInput,
} from "../../scripts/pipeline/trust"

const TODAY = "2026-11-29"
const PAGE = [
  "Applications close on 3 November 2027.",
  "Apply at https://www.example.edu/apply before the deadline.",
  "The scholarship covers tuition and a monthly stipend.",
].join("\n")

function baseInput(overrides: Partial<TrustInput> = {}): TrustInput {
  return {
    authority: "gov",
    evidence: [
      { field: "deadline", quote: "Applications close on 3 November 2027.", sourceUrl: "https://www.example.edu/scholarship" },
      { field: "applyUrl", quote: "Apply at https://www.example.edu/apply before the deadline.", sourceUrl: "https://www.example.edu/scholarship" },
    ],
    pageText: PAGE,
    claims: { deadline: true, eligibility: false, applyRoute: true, documents: true },
    confirmed: { deadline: true, eligibility: false, applyRoute: true },
    independent: { deadline: true, eligibility: false, applyRoute: true },
    corroboratingDomains: 0,
    lastCheckedAt: TODAY,
    today: TODAY,
    priorAccurateCycles: 0,
    officialHost: true,
    inRegistry: true,
    applyUrl: "https://www.example.edu/apply",
    officialHosts: ["example.edu"],
    cycleClosed: false,
    ...overrides,
  }
}

test("official suffixes are recognised, lookalikes are not", () => {
  expect(isOfficialHost("hec.gov.pk")).toBe(true)
  expect(isOfficialHost("www.hec.gov.pk")).toBe(true)
  expect(isOfficialHost("usindh.edu.pk")).toBe(true)
  expect(isOfficialHost("ox.ac.uk")).toBe(true)
  expect(isOfficialHost("example.edu")).toBe(true)
  expect(isOfficialHost("example.org")).toBe(false)
  expect(isOfficialHost("notgov.pk")).toBe(false)
  expect(isOfficialHost("gov.pk.evil.example")).toBe(false)
})

test("hosts are classified before they can become a program", () => {
  expect(classifyHost("hec.gov.pk", []).authority).toBe("gov")
  expect(classifyHost("daad.de", ["daad.de"])).toEqual({
    authority: "official-provider",
    official: true,
    inRegistry: true,
  })
  expect(classifyHost("daad.de", []).authority).toBe("recognised-body")
  expect(classifyHost("dawn.com", []).authority).toBe("publication")
  expect(classifyHost("scholarships.com", []).authority).toBe("aggregator")
  expect(classifyHost("facebook.com", []).authority).toBe("unknown")
})

test("bands and weaker-band selection", () => {
  expect(bandForScore(80)).toBe("verified")
  expect(bandForScore(79)).toBe("provisional")
  expect(bandForScore(60)).toBe("provisional")
  expect(bandForScore(59)).toBe("third-party")
  expect(bandForScore(35)).toBe("third-party")
  expect(bandForScore(34)).toBe("unverified")
  expect(weakerBand("verified", "provisional")).toBe("provisional")
  expect(weakerBand("third-party", "provisional")).toBe("third-party")
})

test("an official page with quotes and a second verifier reaches 80", () => {
  const result = assessTrust(baseInput())

  expect(result.score).toBe(80)
  expect(result.band).toBe("verified")
  expect(result.destination).toBe("program")
  expect(result.applyAllowed).toBe(true)
  expect(result.gates).toEqual([])
})

test("a missing second verifier caps the band at provisional and blocks Apply", () => {
  const result = assessTrust(
    baseInput({
      independent: { deadline: false, eligibility: false, applyRoute: false },
    }),
  )

  expect(result.score).toBe(60)
  expect(result.band).toBe("provisional")
  expect(result.destination).toBe("program")
  expect(result.applyAllowed).toBe(false)
  expect(result.gates.join(" ")).toMatch(/G2/)
})

test("a quote that is not on the page zeroes evidence quality", () => {
  const result = assessTrust(
    baseInput({
      evidence: [
        { field: "deadline", quote: "Applications close on 3 December 2027.", sourceUrl: "https://www.example.edu/scholarship" },
      ],
    }),
  )

  expect(result.factors.find((factor) => factor.id === "evidence-quality")?.value).toBe(0)
  expect(result.band).toBe("third-party")
  expect(result.destination).toBe("lead")
})

test("a third-party report becomes a lead, never a program", () => {
  const result = assessTrust(
    baseInput({
      authority: "recognised-body",
      evidence: [],
      pageText: null,
      claims: { deadline: false, eligibility: false, applyRoute: false },
      confirmed: { deadline: false, eligibility: false, applyRoute: false },
      independent: { deadline: false, eligibility: false, applyRoute: false },
      corroboratingDomains: 2,
      officialHost: false,
      inRegistry: false,
      applyUrl: null,
      officialHosts: [],
    }),
  )

  expect(result.band).toBe("third-party")
  expect(result.leadOnly).toBe(true)
  expect(result.destination).toBe("lead")
  expect(result.applyAllowed).toBe(false)
  expect(result.gates.join(" ")).toMatch(/G1/)
  expect(result.gates.join(" ")).toMatch(/G6/)
})

test("a scam signal rejects the item whatever the score", () => {
  const result = assessTrust(baseInput({ scamSignals: ["application fee"] }))

  expect(result.band).toBe("unverified")
  expect(result.destination).toBe("reject")
  expect(result.gates.join(" ")).toMatch(/G4/)
})

test("a closed cycle never allows Apply", () => {
  const result = assessTrust(baseInput({ cycleClosed: true }))

  expect(result.band).toBe("verified")
  expect(result.applyAllowed).toBe(false)
  expect(result.gates.join(" ")).toMatch(/G5/)
})

test("an apply host outside the official domain is flagged", () => {
  const result = assessTrust(baseInput({ applyUrl: "https://apply.example.net/form" }))

  expect(result.applyAllowed).toBe(false)
  expect(result.gates.join(" ")).toMatch(/G3/)
})

test("freshness decays with age", () => {
  const fresh = assessTrust(baseInput())
  const old = assessTrust(baseInput({ lastCheckedAt: "2025-01-01" }))

  expect(fresh.factors.find((factor) => factor.id === "freshness")?.value).toBe(5)
  expect(old.factors.find((factor) => factor.id === "freshness")?.value).toBe(0)
})
