// Route a discovered candidate to exactly one destination: a program, a lead,
// or the rejected audit trail. The decision is deterministic once the evidence
// and the trust score are in hand; no human approval step exists.
import type { Lead, Program, Trust } from "../../src/lib/schema"
import { extractScholarship, repairExtraction, validateExtraction } from "./extract"
import { FetchError, fetchText, robotsAllows, type FetchLike } from "./fetch"
import { leadIdFor, promoteLead, upsertLead, writeLeadFile } from "./leads"
import { createProgramFromExtraction, writeProgramFile } from "./publish"
import { writeDiscoveredSource } from "./sources"
import { normalizeUrl } from "./text"
import { assessTrust, classifyHost, type HostAuthority } from "./trust"
import type {
  Candidate,
  EvidenceFact,
  PageSnapshot,
  PipelineConfig,
  Router,
  SourceConfig,
} from "./types"
import { verifyExtraction } from "./verify-extraction"

export interface RouteOptions {
  config: PipelineConfig
  router: Router
  now: Date
  today: string
  fetchImpl: FetchLike
  programs: Map<string, Program>
  leads: Lead[]
  candidates: Candidate[]
  /** Pages already fetched during discovery, keyed by normalized URL. */
  pages?: Map<string, PageSnapshot>
  registrySources: SourceConfig[]
  /** Host -> number of earlier cycles that needed no correction. */
  priorCycles?: Map<string, number>
  dryRun?: boolean
}

export interface RoutedCandidate {
  candidateId: string
  destination: "program" | "lead" | "reject" | "existing"
  reason: string
  programId?: string
  leadId?: string
}

export interface RouteResult {
  programs: Program[]
  leads: Lead[]
  candidates: Candidate[]
  routed: RoutedCandidate[]
  /** Lead ids that became programs in this pass. */
  promoted: string[]
  errors: string[]
}

function slugFor(title: string, existing: Set<string>): string {
  const base =
    title
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "scholarship"
  let id = base
  let suffix = 2
  while (existing.has(id)) {
    id = `${base}-${suffix}`
    suffix += 1
  }
  return id
}

function providerTypeFor(host: string, authority: HostAuthority): Program["providerType"] {
  if (/(^|\.)(gov|gob)(\.[a-z]{2})?$/.test(host)) return "gov"
  if (/(^|\.)(edu|ac)(\.[a-z]{2})?$/.test(host)) return "university"
  if (authority.authority === "recognised-body") return "foundation"
  return "org"
}

function officialHostsFor(host: string, sources: SourceConfig[]): string[] {
  const hosts = new Set<string>()
  for (const source of sources) {
    for (const entry of source.officialHosts) {
      const normalized = entry.toLowerCase().replace(/^www\d*\./, "")
      if (host === normalized || host.endsWith(`.${normalized}`)) hosts.add(entry)
    }
  }
  if (hosts.size === 0) hosts.add(host)
  return [...hosts]
}

async function fetchPage(
  url: string,
  config: PipelineConfig,
  fetchImpl: FetchLike,
): Promise<PageSnapshot | null> {
  let allowed = false
  try {
    allowed = await robotsAllows(url, {
      fetchImpl,
      userAgent: config.userAgent,
      timeoutMs: 15_000,
    })
  } catch {
    allowed = false
  }
  if (!allowed) return null

  try {
    return await fetchText(url, {
      fetchImpl,
      timeoutMs: config.requestTimeoutMs,
      maxAttempts: config.maxAttempts,
      userAgent: config.userAgent,
    })
  } catch (err) {
    if (err instanceof FetchError) return null
    throw err
  }
}

function evidenceHosts(evidence: EvidenceFact[]): Set<string> {
  const hosts = new Set<string>()
  for (const item of evidence) {
    try {
      hosts.add(new URL(item.sourceUrl).hostname.toLowerCase().replace(/^www\d*\./, ""))
    } catch {
      // An invalid evidence URL is ignored; the quote gate handles it later.
    }
  }
  return hosts
}

function trustRecord(assessment: ReturnType<typeof assessTrust>, now: Date): Trust {
  return {
    score: assessment.score,
    band: assessment.band,
    assessedAt: now.toISOString(),
    factors: assessment.factors,
  }
}

function leadFromCandidate(
  candidate: Candidate,
  assessment: ReturnType<typeof assessTrust>,
  options: RouteOptions,
  existingIds: Set<string>,
  existingByUrl: Map<string, Lead>,
): Lead {
  const key = normalizeUrl(candidate.officialUrl)
  const previous = existingByUrl.get(key)
  const status = assessment.destination === "reject" ? "rejected" : "lead"
  const leadId = previous?.leadId ?? leadIdFor(candidate.title, candidate.provider, existingIds)

  return {
    leadId,
    title: candidate.title,
    provider: candidate.provider,
    country: candidate.country,
    sourceUrl: candidate.officialUrl,
    foundVia: candidate.searchProvider ?? candidate.discoveredVia ?? "search",
    firstSeenAt: previous?.firstSeenAt ?? candidate.firstSeenAt ?? candidate.discoveredAt,
    lastChecked: options.today,
    status,
    rejectionReason:
      status === "rejected" ? `Trust route rejected: ${assessment.gates.join("; ")}` : null,
    trust: trustRecord(assessment, options.now),
    evidence: candidate.evidence
      .filter((item) => item.sourceUrl.startsWith("https://"))
      .slice(0, 8),
    promotedTo: previous?.promotedTo ?? null,
  }
}

/**
 * Route every candidate. The caller owns the program and lead files; this
 * function only returns the next state and, unless it is a dry run, writes the
 * new program and lead files atomically.
 */
export async function routeCandidates(options: RouteOptions): Promise<RouteResult> {
  const {
    config,
    router,
    now,
    today,
    fetchImpl,
    programs,
    registrySources,
    priorCycles,
    dryRun = false,
  } = options

  const result: RouteResult = {
    programs: [],
    leads: options.leads,
    candidates: options.candidates.map((item) => ({ ...item })),
    routed: [],
    promoted: [],
    errors: [],
  }

  const existingIds = new Set(options.leads.map((lead) => lead.leadId))
  const existingByUrl = new Map(
    options.leads.map((lead) => [normalizeUrl(lead.sourceUrl), lead]),
  )
  const programUrls = new Set(
    [...programs.values()].map((program) => normalizeUrl(program.officialUrl)),
  )
  const programByUrl = new Map(
    [...programs.values()].map((program) => [normalizeUrl(program.officialUrl), program.programId]),
  )
  const programIds = new Set(programs.keys())
  const registryHosts = registrySources.flatMap((source) => source.officialHosts)

  // A lead and a program must never describe the same page. Whenever a URL is
  // known to be a program, the matching pointer leaves the public shelf.
  const promoteForUrl = (urlKey: string, programId: string): void => {
    const previousLead = existingByUrl.get(urlKey)
    if (!previousLead || previousLead.status === "promoted") return

    const promoted = promoteLead(previousLead, programId, today)
    if (!dryRun) writeLeadFile(promoted, config.leadsDir)
    existingByUrl.set(urlKey, promoted)
    result.leads = upsertLead(result.leads, promoted)
    result.promoted.push(promoted.leadId)
  }

  for (let index = 0; index < result.candidates.length; index += 1) {
    const candidate = result.candidates[index]!
    if (candidate.status !== "pending-review") continue

    const key = normalizeUrl(candidate.officialUrl)
    let host = ""
    try {
      host = new URL(candidate.officialUrl).hostname.toLowerCase().replace(/^www\d*\./, "")
    } catch {
      result.errors.push(`Invalid candidate URL: ${candidate.officialUrl}`)
      continue
    }

    if (!candidate.officialUrl.startsWith("https://")) {
      result.candidates[index] = {
        ...candidate,
        status: "rejected",
        routeReason: "Only HTTPS pages can become a program or a lead",
      }
      result.routed.push({
        candidateId: candidate.candidateId,
        destination: "reject",
        reason: "Only HTTPS pages can become a program or a lead",
      })
      continue
    }

    if (programUrls.has(key)) {
      const existingProgramId = programByUrl.get(key)
      if (existingProgramId) promoteForUrl(key, existingProgramId)
      result.candidates[index] = {
        ...candidate,
        status: "published",
        routeReason: "Already published; the monitor path owns this program",
      }
      result.routed.push({
        candidateId: candidate.candidateId,
        destination: "existing",
        reason: "Already published",
      })
      continue
    }

    const authority = classifyHost(host, registryHosts)

    if (authority.authority === "aggregator" || authority.authority === "unknown") {
      result.candidates[index] = {
        ...candidate,
        status: "rejected",
        routeReason:
          authority.authority === "aggregator"
            ? "Aggregator: discovery only, never a fact source"
            : "Unknown or social host",
      }
      result.routed.push({
        candidateId: candidate.candidateId,
        destination: "reject",
        reason: result.candidates[index]!.routeReason!,
      })
      continue
    }

    if (authority.official) {
      const page =
        options.pages?.get(key) ??
        options.pages?.get(normalizeUrl(candidate.officialUrl)) ??
        (await fetchPage(candidate.officialUrl, config, fetchImpl))
      if (!page) {
        result.candidates[index] = {
          ...candidate,
          status: "rejected",
          routeReason: "The official page could not be fetched or is disallowed by robots.txt",
        }
        result.routed.push({
          candidateId: candidate.candidateId,
          destination: "reject",
          reason: result.candidates[index]!.routeReason!,
        })
        continue
      }

      const source: SourceConfig = {
        sourceId: candidate.sourceId || "search",
        programId: null,
        provider: candidate.provider,
        officialHosts: officialHostsFor(host, registrySources),
        pageUrls: [candidate.officialUrl],
        indexUrls: [],
        discovery: true,
        archived: false,
        mode: "extract",
      }

      try {
        const extracted = await extractScholarship({
          source,
          snapshot: page,
          promptsDir: config.promptsDir,
          router,
        })
        let extraction = extracted.extraction
        const errors = validateExtraction(extraction, page, source)
        if (errors.length > 0) {
          const repaired = await repairExtraction({
            source,
            snapshot: page,
            promptsDir: config.promptsDir,
            router,
            previous: extraction,
            errors,
          })
          extraction = repaired.extraction
        }

        if (extraction.pageKind !== "program" || extraction.cycles.length === 0) {
          result.candidates[index] = {
            ...candidate,
            status: "rejected",
            routeReason: "The official page does not describe one scholarship program",
          }
          result.routed.push({
            candidateId: candidate.candidateId,
            destination: "reject",
            reason: result.candidates[index]!.routeReason!,
          })
          continue
        }

        const verified = await verifyExtraction(
          router,
          source,
          page,
          extraction,
          extracted.providerIds,
          config,
          today,
          fetchImpl,
        )

        const evidence = verified.extraction.cycles.flatMap((cycle) => cycle.evidence)
        const applyUrl =
          verified.extraction.cycles.find((cycle) => cycle.apply.url !== null)?.apply.url ?? null
        const hasDeadline = verified.extraction.cycles.some(
          (cycle) => cycle.dates.deadline !== null,
        )
        const cycleClosed = verified.extraction.cycles.every(
          (cycle) => cycle.status === "closed",
        )

        const assessment = assessTrust({
          authority: authority.authority,
          evidence,
          pageText: page.text,
          claims: {
            deadline: hasDeadline,
            eligibility: false,
            applyRoute: applyUrl !== null,
            documents:
              verified.guideVerified &&
              (verified.extraction.guide?.documents.length ?? 0) > 0,
          },
          confirmed: {
            deadline: verified.verifiedFields.has("deadline"),
            eligibility: false,
            applyRoute: verified.verifiedFields.has("applyUrl"),
          },
          independent: {
            deadline: verified.verifiedFields.has("deadline"),
            eligibility: false,
            applyRoute: verified.verifiedFields.has("applyUrl"),
          },
          corroboratingDomains: Math.max(0, evidenceHosts(evidence).size - 1),
          lastCheckedAt: today,
          today,
          priorAccurateCycles: priorCycles?.get(host) ?? 0,
          officialHost: true,
          inRegistry: authority.inRegistry,
          applyUrl,
          officialHosts: source.officialHosts,
          cycleClosed,
        })

        if (assessment.destination === "program") {
          const programId = slugFor(candidate.title, programIds)
          const program = createProgramFromExtraction({
            programId,
            title: candidate.title,
            provider: candidate.provider,
            providerType: providerTypeFor(host, authority),
            country: candidate.country ?? "Not confirmed",
            officialUrl: candidate.officialUrl,
            extraction: verified.extraction,
            source,
            trust: trustRecord(assessment, now),
            verifiedFields: verified.verifiedFields,
            guideVerified: verified.guideVerified,
            today,
            now,
          })

          if (!dryRun) writeProgramFile(program, config.dataDir)
          // Register the new program for the daily walk. Without this the
          // program is published once and never re-checked, so its deadline
          // silently goes stale. The overlay is machine-owned; the curated
          // registry still wins on any sourceId collision.
          if (!dryRun) {
            writeDiscoveredSource(config.discoveredSourcesPath, {
              // Derive the sourceId from the program, not the candidate: many
              // search candidates share sourceId "search", which would collide.
              sourceId: `auto-${program.programId}`,
              programId: program.programId,
              provider: candidate.provider,
              officialHosts: officialHostsFor(host, registrySources),
              pageUrls: [candidate.officialUrl],
              indexUrls: [],
              discovery: false,
              archived: false,
              mode: "extract",
            })
          }
          programs.set(program.programId, program)
          programIds.add(program.programId)
          programUrls.add(key)
          result.programs.push(program)

          // The same page was previously only a pointer. Now that it is a
          // program, the lead must leave the public shelf: two listings for
          // one scholarship is the exact confusion the leads split prevents.
          promoteForUrl(key, program.programId)

          result.candidates[index] = {
            ...candidate,
            status: "published",
            programId: program.programId,
            routeReason: `Published as ${assessment.band}`,
            trust: { score: assessment.score, band: assessment.band },
          }
          result.routed.push({
            candidateId: candidate.candidateId,
            destination: "program",
            programId: program.programId,
            reason: `Published as ${assessment.band}`,
          })
          continue
        }

        const lead = leadFromCandidate(candidate, assessment, options, existingIds, existingByUrl)
        if (!dryRun) writeLeadFile(lead, config.leadsDir)
        existingIds.add(lead.leadId)
        existingByUrl.set(key, lead)
        result.leads = upsertLead(result.leads, lead)
        result.candidates[index] = {
          ...candidate,
          status: assessment.destination === "reject" ? "rejected" : "lead",
          leadId: lead.leadId,
          routeReason:
            assessment.destination === "reject"
              ? `Rejected: ${assessment.gates.join("; ")}`
              : `Lead only: ${assessment.gates.join("; ")}`,
          trust: { score: assessment.score, band: assessment.band },
        }
        result.routed.push({
          candidateId: candidate.candidateId,
          destination: assessment.destination === "reject" ? "reject" : "lead",
          leadId: lead.leadId,
          reason: result.candidates[index]!.routeReason!,
        })
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err)
        result.errors.push(`${candidate.candidateId}: ${message}`)
      }
      continue
    }

    // A recognised body or publication is a lead, never a program.
    const assessment = assessTrust({
      authority: authority.authority,
      evidence: candidate.evidence,
      pageText: null,
      claims: { deadline: false, eligibility: false, applyRoute: false },
      confirmed: { deadline: false, eligibility: false, applyRoute: false },
      independent: { deadline: false, eligibility: false, applyRoute: false },
      corroboratingDomains: evidenceHosts(candidate.evidence).size,
      lastCheckedAt: today,
      today,
      priorAccurateCycles: 0,
      officialHost: false,
      inRegistry: false,
      applyUrl: null,
      officialHosts: [],
    })

    const lead = leadFromCandidate(candidate, assessment, options, existingIds, existingByUrl)
    if (!dryRun) writeLeadFile(lead, config.leadsDir)
    existingIds.add(lead.leadId)
    existingByUrl.set(key, lead)
    result.leads = upsertLead(result.leads, lead)
    result.candidates[index] = {
      ...candidate,
      status: assessment.destination === "reject" ? "rejected" : "lead",
      leadId: lead.leadId,
      routeReason:
        assessment.destination === "reject"
          ? `Rejected: ${assessment.gates.join("; ")}`
          : `Lead only: ${assessment.gates.join("; ")}`,
      trust: { score: assessment.score, band: assessment.band },
    }
    result.routed.push({
      candidateId: candidate.candidateId,
      destination: assessment.destination === "reject" ? "reject" : "lead",
      leadId: lead.leadId,
      reason: result.candidates[index]!.routeReason!,
    })
  }

  return result
}
