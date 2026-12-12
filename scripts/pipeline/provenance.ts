// Provenance gate: a fact may only come from an official host, or from a page
// the official page itself links to. The tracker records where each URL was
// first seen so the program's source list can show the parent chain.
import { extractLinks } from "./html"
import { normalizeUrl } from "./text"
import type { PageSnapshot } from "./types"

export type HostClass = "gov" | "edu" | "official-provider" | "aggregator" | "unknown"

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

function normalizedHost(url: string): string | null {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\d*\./, "")
  } catch {
    return null
  }
}

/** True when `host` equals `entry` or is a subdomain of it. */
export function hostMatches(host: string, entry: string): boolean {
  const normalized = host.toLowerCase().replace(/^www\d*\./, "")
  const allowed = entry.toLowerCase().replace(/^www\d*\./, "")
  return normalized === allowed || normalized.endsWith(`.${allowed}`)
}

/** Classify a URL's host for the provenance gate. */
export function classifyHost(url: string, officialHosts: string[] = []): HostClass {
  const host = normalizedHost(url)
  if (host === null) return "unknown"
  if (/(^|\.)(gov|gob)(\.[a-z]{2})?$/.test(host)) return "gov"
  if (/(^|\.)(edu|ac)(\.[a-z]{2})?$/.test(host)) return "edu"
  if (officialHosts.some((entry) => hostMatches(host, entry))) return "official-provider"
  if (AGGREGATORS.has(host)) return "aggregator"
  return "unknown"
}

/** True when the URL's host is on the official host list. */
export function hostAllowed(url: string, officialHosts: string[]): boolean {
  const host = normalizedHost(url)
  if (host === null) return false
  return officialHosts.some((entry) => hostMatches(host, entry))
}

/** A stable key for deduping URLs: normalized, fragment-free. */
export function normalizeUrlKey(url: string): string {
  return normalizeUrl(url)
}

/** True when the URL appears as a link or raw URL on the page. */
export function linkAppearsInPage(
  url: string,
  page: Pick<PageSnapshot, "text" | "html" | "finalUrl">,
): boolean {
  const target = normalizeUrlKey(url)
  for (const href of extractLinks(page.html ?? "", page.finalUrl)) {
    if (normalizeUrlKey(href) === target) return true
  }
  return page.text.includes(url)
}

export interface UrlProvenance {
  url: string
  parentUrl: string | null
  class: HostClass
  allowed: boolean
  title: string | null
}

/**
 * Track where each URL was first read. A URL is allowed when its host is
 * official, or when its parent was already allowed and the parent's page
 * links to it.
 */
export class ProvenanceTracker {
  private readonly officialHosts: string[]
  private readonly entries: UrlProvenance[] = []
  private readonly byKey = new Map<string, UrlProvenance>()

  constructor(seedUrl: string, officialHosts: string[]) {
    this.officialHosts = officialHosts
    const key = normalizeUrlKey(seedUrl)
    const seed: UrlProvenance = {
      url: seedUrl,
      parentUrl: null,
      class: classifyHost(seedUrl, officialHosts),
      allowed: hostAllowed(seedUrl, officialHosts),
      title: null,
    }
    this.entries.push(seed)
    this.byKey.set(key, seed)
  }

  /** True when the URL is allowed without recording a new read. */
  allows(url: string): boolean {
    const existing = this.byKey.get(normalizeUrlKey(url))
    if (existing) return existing.allowed
    return hostAllowed(url, this.officialHosts)
  }

  /** Record a read of `url` from `parentUrl`'s page. */
  record(
    url: string,
    parentUrl: string,
    page: PageSnapshot,
  ): { allowed: boolean; reason: string } {
    const key = normalizeUrlKey(url)
    const existing = this.byKey.get(key)
    if (existing) {
      // The seed is recorded before its page is read. Fill the title in when
      // the page finally arrives, without disturbing first-read order.
      if (existing.title === null && page.title) existing.title = page.title
      return { allowed: existing.allowed, reason: "already recorded" }
    }

    const parent = this.byKey.get(normalizeUrlKey(parentUrl)) ?? null
    const onOfficialHost = hostAllowed(url, this.officialHosts)
    const linkedFromAllowedParent =
      parent !== null && parent.allowed && linkAppearsInPage(url, page)

    const allowed = onOfficialHost || linkedFromAllowedParent
    const reason = onOfficialHost
      ? "official host"
      : linkedFromAllowedParent
        ? `linked from ${parent!.url}`
        : parent === null
          ? "parent page was not read"
          : parent.allowed
            ? "not linked from the parent page"
            : "parent page is not an allowed source"

    const entry: UrlProvenance = {
      url,
      parentUrl: parent?.url ?? null,
      class: classifyHost(url, this.officialHosts),
      allowed,
      title: page.title ?? null,
    }
    this.entries.push(entry)
    this.byKey.set(key, entry)
    return { allowed, reason }
  }

  /** Every recorded URL in first-read order. */
  sources(): UrlProvenance[] {
    return [...this.entries]
  }
}