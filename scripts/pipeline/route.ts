// Route a discovered candidate to exactly one destination: a program, a lead,
// or the rejected audit trail. A candidate publishes only when its final URL
// is on the source's official hosts; no human approval step exists.
import type { Lead, Program } from "../../src/lib/schema"
import { extractScholarship, repairExtraction, validateExtraction } from "./extract"
import { FetchError, fetchText, robotsAllows, type FetchLike } from "./fetch"
import { classifyHost, type HostAuthority } from "./host"
import { leadIdFor, promoteLead, upsertLead, writeLeadFile } from "./leads"
import { createProgramFromExtraction, writeProgramFile } from "./publish"
import { writeDiscoveredSource } from "./sources"
import { normalizeUrl } from "./text"
import type {
  Candidate,
  PageSnapshot,
  PipelineConfig,
  Router,
  SourceConfig,
} from "./types"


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



function leadFromCandidate(
  candidate: Candidate,
  status: Lead["status"],
  reason: string | null,
  options: RouteOptions,
  existingIds: Set<string>,
  existingByUrl: Map<string, Lead>,
): Lead {
  const key = normalizeUrl(candidate.officialUrl)
  const previous = existingByUrl.get(key)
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
    rejectionReason: status === "rejected" ? reason : null,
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

        const programId = slugFor(candidate.title, programIds)
        const program = createProgramFromExtraction({
          programId,
          title: candidate.title,
          provider: candidate.provider,
          providerType: providerTypeFor(host, authority),
          country: candidate.country ?? "Not confirmed",
          officialUrl: candidate.officialUrl,
          extraction,
          source,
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
          routeReason: "Published from an official page",
        }
        result.routed.push({
          candidateId: candidate.candidateId,
          destination: "program",
          programId: program.programId,
          reason: "Published from an official page",
        })
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err)
        result.errors.push(`${candidate.candidateId}: ${message}`)
      }
      continue
    }

    // A recognised body or publication is a lead, never a program.
    const leadReason =
      authority.authority === "recognised-body"
        ? "Recognised body, not an official host"
        : "Publication, not an official host"
    const lead = leadFromCandidate(candidate, "lead", leadReason, options, existingIds, existingByUrl)
    if (!dryRun) writeLeadFile(lead, config.leadsDir)
    existingIds.add(lead.leadId)
    existingByUrl.set(key, lead)
    result.leads = upsertLead(result.leads, lead)
    result.candidates[index] = {
      ...candidate,
      status: "lead",
      leadId: lead.leadId,
      routeReason: `Lead only: ${leadReason}`,
    }
    result.routed.push({
      candidateId: candidate.candidateId,
      destination: "lead",
      leadId: lead.leadId,
      reason: result.candidates[index]!.routeReason!,
    })
  }

  return result
}
