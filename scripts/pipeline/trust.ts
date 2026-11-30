// Deterministic trust scoring. Every point is tied to a named factor so the
// site can explain a stamp instead of asking the student to trust an opaque
// model. The score never upgrades a per-field verification value; it only
// describes the item and decides where it may be rendered.
import { quoteAppearsIn } from "./text"
import type { EvidenceFact } from "./types"

export type SourceAuthority =
  | "gov"
  | "official-provider"
  | "recognised-body"
  | "publication"
  | "aggregator"
  | "unknown"

export type TrustBand = "verified" | "provisional" | "third-party" | "unverified"

export const TRUST_BANDS: readonly TrustBand[] = [
  "verified",
  "provisional",
  "third-party",
  "unverified",
]

export const AUTHORITY_SCORES: Record<SourceAuthority, number> = {
  gov: 30,
  "official-provider": 26,
  "recognised-body": 22,
  publication: 10,
  aggregator: 4,
  unknown: 0,
}

export interface TrustFactor {
  id: string
  value: number
  max: number
  note: string
}

export interface TrustClaims {
  deadline: boolean
  eligibility: boolean
  applyRoute: boolean
  documents?: boolean
}

export interface TrustInput {
  authority: SourceAuthority
  /** Always empty in the no-evidence model; kept so trust.ts still compiles until Task 4. */
  evidence: EvidenceFact[]
  /** The page text the quotes claim to come from, when the robot has it. */
  pageText: string | null
  /** Core fields the item actually claims to cover. */
  claims: TrustClaims
  /** Core fields whose quote passed a deterministic check. */
  confirmed: TrustClaims
  /** Core fields a second provider confirmed. */
  independent: TrustClaims
  /** Distinct official-ish domains reporting the same cycle. */
  corroboratingDomains: number
  /** YYYY-MM-DD of the last official check. */
  lastCheckedAt: string
  today: string
  /** Published cycles from this host that have not needed correction. */
  priorAccurateCycles: number
  conflicts?: string[]
  scamSignals?: string[]
  officialHost: boolean
  inRegistry: boolean
  applyUrl: string | null
  officialHosts: string[]
  cycleClosed?: boolean
}

export interface TrustAssessment {
  score: number
  band: TrustBand
  factors: TrustFactor[]
  gates: string[]
  leadOnly: boolean
  applyAllowed: boolean
  destination: "program" | "lead" | "reject"
}

const BAND_RANK: Record<TrustBand, number> = {
  unverified: 0,
  "third-party": 1,
  provisional: 2,
  verified: 3,
}

export function bandForScore(score: number): TrustBand {
  if (score >= 80) return "verified"
  if (score >= 60) return "provisional"
  if (score >= 35) return "third-party"
  return "unverified"
}

export function weakerBand(a: TrustBand, b: TrustBand): TrustBand {
  return BAND_RANK[a] <= BAND_RANK[b] ? a : b
}

/** True for a government, university, or intergovernmental host. */
export function isOfficialHost(host: string): boolean {
  const normalized = host.toLowerCase().replace(/^www\d*\./, "")
  return /(^|\.)(gov|gob|edu|ac|mil|int)(\.[a-z]{2})?$/.test(normalized)
}

function hostMatches(host: string, entry: string): boolean {
  const normalized = host.toLowerCase().replace(/^www\d*\./, "")
  const allowed = entry.toLowerCase().replace(/^www\d*\./, "")
  return normalized === allowed || normalized.endsWith(`.${allowed}`)
}

const RECOGNISED_BODIES = new Set([
  "chevening.org",
  "usefp.org",
  "daad.de",
  "eacea.ec.europa.eu",
  "ec.europa.eu",
  "cscuk.fcdo.gov.uk",
  "turkiyeburslari.gov.tr",
  "commonwealth.int",
  "mastercardfdn.org",
  "akdn.org",
  "isdb.org",
  "gatescambridge.org",
  "rhodeshouse.ox.ac.uk",
  "australiaawards.gov.au",
  "dfat.gov.au",
  "studyinkorea.go.kr",
  "studyinjapan.go.jp",
  "campuschina.org",
  "fulbright.org",
  "britishcouncil.org",
  "unesco.org",
  "unicef.org",
  "undp.org",
  "worldbank.org",
  "adb.org",
  "afdb.org",
])

const PUBLICATIONS = new Set([
  "dawn.com",
  "tribune.com.pk",
  "thenews.com.pk",
  "geo.tv",
  "arynews.tv",
  "brecorder.com",
  "dailytimes.com.pk",
  "nation.com.pk",
  "pakistantoday.com.pk",
  "bbc.com",
  "theguardian.com",
  "aljazeera.com",
  "reuters.com",
  "apnews.com",
])

const AGGREGATORS = new Set([
  "scholarships.com",
  "scholarshipowl.com",
  "scholarshipsads.com",
  "scholarshipdb.net",
  "findamasters.com",
  "findaphd.com",
  "studyportals.com",
  "mastersportal.com",
  "educations.com",
  "topuniversities.com",
  "idp.com",
  "studyabroad.com",
  "scholarship-positions.com",
  "opportunitiescorners.com",
  "opportunitiesforafricans.com",
  "opportunitydesk.org",
  "scholars4dev.com",
  "wemakechange.org",
  "fundsforngos.org",
  "unigo.com",
  "niche.com",
  "collegeboard.org",
  "fastweb.com",
  "bold.org",
  "scholarshipamerica.org",
  "petersons.com",
])

export interface HostAuthority {
  authority: SourceAuthority
  official: boolean
  inRegistry: boolean
}

/** Classify a host before it can become a program, a lead, or nothing. */
export function classifyHost(host: string, officialHosts: string[] = []): HostAuthority {
  const normalized = host.toLowerCase().replace(/^www\d*\./, "")
  const inRegistry = officialHosts.some((entry) => hostMatches(normalized, entry))

  if (isOfficialHost(normalized)) {
    return { authority: "gov", official: true, inRegistry }
  }
  if (inRegistry) {
    return { authority: "official-provider", official: true, inRegistry }
  }
  if (RECOGNISED_BODIES.has(normalized)) {
    return { authority: "recognised-body", official: false, inRegistry }
  }
  if (PUBLICATIONS.has(normalized)) {
    return { authority: "publication", official: false, inRegistry }
  }
  if (AGGREGATORS.has(normalized)) {
    return { authority: "aggregator", official: false, inRegistry }
  }
  return { authority: "unknown", official: false, inRegistry }
}

function coreFields(claims: TrustClaims): Array<keyof TrustClaims> {
  return (["deadline", "eligibility", "applyRoute"] as const).filter((field) => claims[field])
}

function evidenceFactor(input: TrustInput, claimed: Array<keyof TrustClaims>): TrustFactor {
  const max = 20
  if (claimed.length === 0) {
    return { id: "evidence-quality", value: 0, max, note: "No core fact claimed" }
  }
  if (input.pageText === null) {
    return { id: "evidence-quality", value: 0, max, note: "No page text to check the quotes against" }
  }
  if (input.evidence.some((item) => !quoteAppearsIn(item.quote, input.pageText!))) {
    return { id: "evidence-quality", value: 0, max, note: "A quote is not on the page" }
  }

  const fields = new Set(input.evidence.map((item) => item.field))
  const covered = claimed.filter((field) => {
    if (field === "applyRoute") return fields.has("applyUrl")
    return fields.has(field)
  }).length

  if (covered === claimed.length) {
    return { id: "evidence-quality", value: 20, max, note: "Every claimed core fact has an exact quote" }
  }
  if (covered > 0) {
    return {
      id: "evidence-quality",
      value: 10,
      max,
      note: `${covered} of ${claimed.length} claimed core facts have an exact quote`,
    }
  }
  return { id: "evidence-quality", value: 0, max, note: "No core fact has an exact quote" }
}

function independentFactor(input: TrustInput, claimed: Array<keyof TrustClaims>): TrustFactor {
  const max = 20
  if (claimed.length === 0) {
    return { id: "independent-verification", value: 0, max, note: "No core fact to verify" }
  }
  const verified = claimed.filter((field) => input.independent[field]).length
  const value = Math.round((verified / claimed.length) * max)
  return {
    id: "independent-verification",
    value,
    max,
    note:
      verified === claimed.length
        ? "A second provider confirmed every core fact"
        : verified === 0
          ? "No second provider confirmed a core fact"
          : `${verified} of ${claimed.length} core facts confirmed by a second provider`,
  }
}

function freshnessFactor(input: TrustInput): TrustFactor {
  const max = 5
  const checked = Date.parse(`${input.lastCheckedAt}T00:00:00.000Z`)
  const today = Date.parse(`${input.today}T00:00:00.000Z`)
  if (Number.isNaN(checked) || Number.isNaN(today) || checked > today) {
    return { id: "freshness", value: 0, max, note: "No reliable check date" }
  }
  const days = Math.floor((today - checked) / 86_400_000)
  if (days <= 30) return { id: "freshness", value: 5, max, note: `Checked ${days} days ago` }
  if (days <= 90) return { id: "freshness", value: 3, max, note: `Checked ${days} days ago` }
  if (days <= 180) return { id: "freshness", value: 1, max, note: `Checked ${days} days ago` }
  return { id: "freshness", value: 0, max, note: `Checked ${days} days ago` }
}

function completenessFactor(input: TrustInput): TrustFactor {
  const max = 5
  const present = [
    input.claims.deadline,
    input.claims.eligibility,
    input.claims.applyRoute,
    input.claims.documents ?? false,
  ].filter(Boolean).length

  if (present >= 3) return { id: "completeness", value: 5, max, note: "Most of the guide is present" }
  if (present === 2) return { id: "completeness", value: 3, max, note: "Part of the guide is present" }
  if (present === 1) return { id: "completeness", value: 1, max, note: "Only one part of the guide is present" }
  return { id: "completeness", value: 0, max, note: "The guide is empty" }
}

function historyFactor(input: TrustInput): TrustFactor {
  const max = 10
  const cycles = Math.max(0, Math.floor(input.priorAccurateCycles))
  const value = cycles === 0 ? 0 : cycles === 1 ? 4 : cycles === 2 ? 7 : 10
  return {
    id: "source-history",
    value,
    max,
    note:
      cycles === 0
        ? "No earlier published cycle from this host"
        : `${cycles} earlier published ${cycles === 1 ? "cycle" : "cycles"} from this host`,
  }
}

/**
 * Score an item. The returned band is the weaker of the score band and every
 * gate that applies; a high score can never lift a field above its evidence.
 */
export function assessTrust(input: TrustInput): TrustAssessment {
  const claimed = coreFields(input.claims)
  const factors: TrustFactor[] = [
    {
      id: "source-authority",
      value: AUTHORITY_SCORES[input.authority],
      max: 30,
      note: authorityNote(input.authority),
    },
    evidenceFactor(input, claimed),
    independentFactor(input, claimed),
    {
      id: "corroboration",
      value: input.corroboratingDomains >= 2 ? 10 : input.corroboratingDomains === 1 ? 5 : 0,
      max: 10,
      note:
        input.corroboratingDomains >= 2
          ? `${input.corroboratingDomains} independent domains report this cycle`
          : input.corroboratingDomains === 1
            ? "One independent domain reports this cycle"
            : "No independent corroboration",
    },
    freshnessFactor(input),
    completenessFactor(input),
    historyFactor(input),
  ]

  if ((input.conflicts ?? []).length > 0) {
    factors.push({
      id: "consistency-penalty",
      value: -15,
      max: 0,
      note: `Conflicting facts: ${input.conflicts!.join("; ")}`,
    })
  }
  if ((input.scamSignals ?? []).length > 0) {
    factors.push({
      id: "scam-penalty",
      value: -40,
      max: 0,
      note: `Scam signals: ${input.scamSignals!.join("; ")}`,
    })
  }

  const raw = factors.reduce((total, factor) => total + factor.value, 0)
  let score = Math.max(0, Math.min(100, raw))
  const gates: string[] = []
  let leadOnly = false
  const rejected = (input.scamSignals ?? []).length > 0

  const hasOfficialQuote =
    input.officialHost &&
    input.pageText !== null &&
    input.evidence.some(
      (item) => item.sourceUrl.startsWith("https://") && quoteAppearsIn(item.quote, input.pageText!),
    )

  if (!hasOfficialQuote) {
    score = Math.min(score, 59)
    leadOnly = true
    gates.push("G1: no official quote, so the item can only be a lead")
  }
  if (!input.officialHost && !input.inRegistry) {
    leadOnly = true
    gates.push("G6: source host is not official and not in the registry")
  }

  const unconfirmed = claimed.filter((field) => !input.independent[field])
  if (unconfirmed.length > 0) {
    gates.push(`G2: ${unconfirmed.join(", ")} not confirmed by a second provider`)
  }

  const hostAllowed =
    input.applyUrl === null ||
    input.officialHosts.some((entry) => {
      try {
        return hostMatches(new URL(input.applyUrl!).hostname, entry)
      } catch {
        return false
      }
    })
  if (input.applyUrl !== null && !hostAllowed) {
    gates.push("G3: apply host is not on the official domain")
  }
  if ((input.scamSignals ?? []).length > 0) {
    gates.push("G4: scam signal, so the item is unverified")
  }
  if (input.cycleClosed) {
    gates.push("G5: the cycle is closed, so Apply is not allowed")
  }

  let band = bandForScore(score)
  if (rejected) band = "unverified"
  if (leadOnly) band = weakerBand(band, "third-party")
  if (unconfirmed.length > 0) band = weakerBand(band, "provisional")

  const applyAllowed =
    band === "verified" &&
    !input.cycleClosed &&
    input.applyUrl !== null &&
    hostAllowed &&
    input.officialHost

  const destination: TrustAssessment["destination"] = rejected
    ? "reject"
    : leadOnly
      ? "lead"
      : band === "verified" || band === "provisional"
        ? "program"
        : "lead"

  return { score, band, factors, gates, leadOnly, applyAllowed, destination }
}

function authorityNote(authority: SourceAuthority): string {
  switch (authority) {
    case "gov":
      return "Government, university, or intergovernmental host"
    case "official-provider":
      return "Official provider already in the registry"
    case "recognised-body":
      return "Recognised scholarship body"
    case "publication":
      return "Established publication"
    case "aggregator":
      return "Aggregator, discovery only"
    default:
      return "Unknown or social host"
  }
}
