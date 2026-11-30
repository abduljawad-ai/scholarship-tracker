// Host classification for routing. There is no score: a candidate publishes
// when its final URL is on a source's official hosts, becomes a lead when the
// host is merely recognised, and is rejected when it is an aggregator or
// unknown. No human approval step exists.

export type SourceAuthority =
  | "gov"
  | "official-provider"
  | "recognised-body"
  | "publication"
  | "aggregator"
  | "unknown"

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

/** True for a government, university, or intergovernmental host. */
export function isOfficialHost(host: string): boolean {
  const normalized = host.toLowerCase().replace(/^www\d*\./, "")
  return /(^|\.)(gov|gob|edu|ac|mil|int)(\.[a-z]{2})?$/.test(normalized)
}

/** True when `host` equals `entry` or is a subdomain of it. */
export function hostMatches(host: string, entry: string): boolean {
  const normalized = host.toLowerCase().replace(/^www\d*\./, "")
  const allowed = entry.toLowerCase().replace(/^www\d*\./, "")
  return normalized === allowed || normalized.endsWith(`.${allowed}`)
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