// The scraper registry. A scraper is chosen for a seed by source id (when one
// host carries unrelated pages) or by the seed's official host. Selection is a
// cheap lookup; the scraper itself still decides whether the fetched page
// matches its layout and returns null when it does not, so the model path can
// run instead.
import type { ResearchSeed } from "../agent/types"
import { akfScraper } from "./akf"
import { akuScraper } from "./aku"
import { australiaScraper } from "./australia"
import { austriaScraper } from "./austria"
import { bantingScraper } from "./banting"
import { bruneiScraper } from "./brunei"
import { cheveningScraper } from "./chevening"
import { cscScraper } from "./csc"
import { daldaScraper } from "./dalda"
import { eiffelScraper } from "./eiffel"
import { erasmusScraper } from "./erasmus"
import { ethScraper } from "./eth"
import { faujiScraper } from "./fauji"
import { gatesScraper } from "./gates"
import { gikiScraper } from "./giki"
import { habibScraper } from "./habib"
import { hecScraper } from "./hec"
import { hongKongScraper } from "./hongkong"
import { hungaricumScraper } from "./hungaricum"
import { ibaScraper } from "./iba"
import { ihsanTrustScraper } from "./ihsantrust"
import { irelandScraper } from "./ireland"
import { isdbScraper } from "./isdb"
import { lumsScraper } from "./lums"
import { mastercardScraper } from "./mastercard"
import { nlScraper } from "./nl"
import { nuScraper } from "./nu"
import { nustScraper } from "./nust"
import { pbmScraper } from "./pbm"
import { pefScraper } from "./pef"
import { polandScraper } from "./poland"
import { punjabHecScraper } from "./punjabhec"
import { rhodesScraper } from "./rhodes"
import { romaniaScraper } from "./romania"
import { schwarzmanScraper } from "./schwarzman"
import { sefScraper } from "./sef"
import { siScraper } from "./si"
import { sindhEducationScraper } from "./sindheducation"
import { swissScraper } from "./swiss"
import { sydneyScraper } from "./sydney"
import { taiwanScraper } from "./taiwan"
import { torontoScraper } from "./toronto"
import { turkiyeScraper } from "./turkiye"
import { ubcScraper } from "./ubc"
import { unswScraper } from "./unsw"
import { usefpScraper } from "./usefp"
import { worldBankScraper } from "./worldbank"
import type { Scraper } from "./types"

/** Ordered most-specific first. */
export const SCRAPERS: Scraper[] = [
  hecScraper,
  usefpScraper,
  cscScraper,
  cheveningScraper,
  erasmusScraper,
  ibaScraper,
  lumsScraper,
  sefScraper,
  sindhEducationScraper,
  habibScraper,
  akuScraper,
  pbmScraper,
  faujiScraper,
  daldaScraper,
  pefScraper,
  ihsanTrustScraper,
  punjabHecScraper,
  nustScraper,
  gikiScraper,
  nuScraper,
  turkiyeScraper,
  australiaScraper,
  hungaricumScraper,
  eiffelScraper,
  siScraper,
  romaniaScraper,
  gatesScraper,
  rhodesScraper,
  akfScraper,
  isdbScraper,
  schwarzmanScraper,
  swissScraper,
  irelandScraper,
  taiwanScraper,
  worldBankScraper,
  bruneiScraper,
  ethScraper,
  bantingScraper,
  mastercardScraper,
  nlScraper,
  austriaScraper,
  polandScraper,
  hongKongScraper,
  torontoScraper,
  ubcScraper,
  sydneyScraper,
  unswScraper,
]

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase()
  } catch {
    return ""
  }
}

function hostMatches(host: string, suffix: string): boolean {
  if (host.length === 0) return false
  const wanted = suffix.toLowerCase()
  return host === wanted || host.endsWith(`.${wanted}`)
}

/** The scraper that owns this seed, or null when the model path should run. */
export function scraperFor(seed: ResearchSeed): Scraper | null {
  const sourceId = seed.sourceId ?? null
  if (sourceId) {
    const byId = SCRAPERS.find((scraper) => scraper.sourceIds?.includes(sourceId))
    if (byId) return byId
  }
  const hosts = [seed.officialUrl, ...(seed.pageUrls ?? [])]
    .map(hostOf)
    .filter((host) => host.length > 0)
  for (const scraper of SCRAPERS) {
    if (scraper.hosts.some((suffix) => hosts.some((host) => hostMatches(host, suffix)))) {
      return scraper
    }
  }
  return null
}
