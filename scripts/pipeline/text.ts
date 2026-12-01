// Text normalization shared by extraction validation and verification.
// Quote checks are intentionally forgiving about typography (smart quotes,
// dashes, line breaks) but strict about the words and numbers themselves.
const FOLD: Record<string, string> = {
  "\u2018": "'",
  "\u2019": "'",
  "\u201a": "'",
  "\u201b": "'",
  "\u201c": '"',
  "\u201d": '"',
  "\u201e": '"',
  "\u201f": '"',
  "\u2010": "-",
  "\u2011": "-",
  "\u2012": "-",
  "\u2013": "-",
  "\u2014": "-",
  "\u2015": "-",
  "\u2212": "-",
  "\u00a0": " ",
  "\u2026": "...",
}

function foldAscii(value: string): string {
  return value.replace(/[\u2010-\u201f\u2212\u00a0\u2026]/g, (char) => FOLD[char] ?? char)
}

/** Lowercase, ASCII-ish punctuation, single spaces. Used only for comparison. */
export function normalizeText(value: string): string {
  return foldAscii(value)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}/\-. ]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
}

/** True when the quote appears in the source after normalization. */
export function quoteAppearsIn(quote: string, sourceText: string): boolean {
  const needle = normalizeText(quote)
  if (!needle) return false
  return normalizeText(sourceText).includes(needle)
}

/**
 * The verifier only needs the evidence, not the first forty thousand
 * characters of a long page. Keep a window around each quote and concatenate
 * the windows, falling back to the page head when nothing is found. The
 * verifier still checks every quote against the full snapshot.
 */
export function buildVerifierExcerpt(
  text: string,
  quotes: string[],
  maxChars = 40_000,
  contextChars = 2_000,
): string {
  if (text.length <= maxChars) return text

  const haystack = foldAscii(text).toLowerCase()
  const intervals: Array<[number, number]> = []

  for (const quote of quotes) {
    const needle = foldAscii(quote).toLowerCase()
    if (!needle) continue
    const at = haystack.indexOf(needle)
    if (at === -1) continue
    intervals.push([
      Math.max(0, at - contextChars),
      Math.min(text.length, at + needle.length + contextChars),
    ])
  }

  if (intervals.length === 0) return text.slice(0, maxChars)

  intervals.sort((a, b) => a[0] - b[0])
  const merged: Array<[number, number]> = []
  for (const [start, end] of intervals) {
    const last = merged[merged.length - 1]
    if (last && start <= last[1]) last[1] = Math.max(last[1], end)
    else merged.push([start, end])
  }

  let excerpt = ""
  for (const [start, end] of merged) {
    if (excerpt.length >= maxChars) break
    const remaining = maxChars - excerpt.length
    const slice = text.slice(start, end)
    excerpt += slice.length <= remaining ? slice : slice.slice(0, remaining)
  }

  return excerpt
}

/** Canonical URL for equality checks: lowercase host, no fragment, no trailing slash. */
export function normalizeUrl(value: string): string {
  try {
    const url = new URL(value)
    url.hash = ""
    // Discovery sometimes reads a URL with a doubled slash in the path
    // (`gov.pk//english/...`). Browsers treat it as one slash, so the same
    // page must not become two sources or two programs.
    url.pathname = url.pathname.replace(/\/{2,}/g, "/")
    const out = url.toString()
    return out.endsWith("/") ? out.slice(0, -1) : out
  } catch {
    return value.trim()
  }
}
