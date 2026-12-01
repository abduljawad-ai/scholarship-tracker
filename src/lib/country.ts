// Country labels arrive in mixed shapes: some records store an ISO code
// ("PK", "USA"), others the full name, and one source stores "Türkiye". The
// local flag SVGs in public/flags are named by ISO 3166-1 alpha-2, so this map
// is the single place that normalises the labels. Regions such as "Global" or
// "Europe" intentionally have no flag and fall back to a globe icon.

const COUNTRY_FLAGS: Record<string, string> = {
  australia: "au",
  austria: "at",
  bangladesh: "bd",
  "brunei darussalam": "bn",
  brunei: "bn",
  canada: "ca",
  china: "cn",
  "european union": "eu",
  france: "fr",
  germany: "de",
  "hong kong": "hk",
  hungary: "hu",
  ireland: "ie",
  kuwait: "kw",
  netherlands: "nl",
  pakistan: "pk",
  pk: "pk",
  poland: "pl",
  romania: "ro",
  "saudi arabia": "sa",
  singapore: "sg",
  sweden: "se",
  switzerland: "ch",
  taiwan: "tw",
  türkiye: "tr",
  turkiye: "tr",
  turkey: "tr",
  uk: "gb",
  "united kingdom": "gb",
  us: "us",
  usa: "us",
  "united states": "us",
  "united states of america": "us",
}

/** ISO 3166-1 alpha-2 code for a stored country label, or null for a region. */
export function countryFlagCode(country: string): string | null {
  return COUNTRY_FLAGS[country.trim().toLowerCase()] ?? null
}
