// Scheme source health check.
//
// Some government hosts cannot be opened from the development machine: DNS
// fails, TLS chains are incomplete, or the local network blocks the host. That
// says nothing about the page. This script runs the same fetch from a GitHub
// runner, where most of those hosts answer, and prints one table a human can
// read.
//
// It reports facts about the fetch — status, size, title, and whether the page
// text contains the three rules a source must state. It does NOT decide that a
// page is verified: see docs/scheme-sources.md for the gate.
//
// Usage:
//   npx tsx scripts/source-health.ts            # probe + discover
//   npx tsx scripts/source-health.ts --probe    # probe only
//   npx tsx scripts/source-health.ts --discover # discovery only
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { pathToFileURL } from "node:url"

interface ProbeEntry {
  provider: string
  url: string
  /** Why the URL is on the list: complete, partial, dead, index. */
  state: string
}

interface IndexEntry {
  provider: string
  url: string
  /** Extra words that make a link on this page worth checking. */
  keywords?: string[]
}

interface CandidateFile {
  probe: ProbeEntry[]
  index: IndexEntry[]
}

const CANDIDATES = path.resolve(process.cwd(), "pipeline/scheme-candidates.json")
const REPORT = path.resolve(process.cwd(), "test-results/source-health.md")

const TIMEOUT_MS = 25_000
const MAX_BYTES = 3_000_000
const USER_AGENT =
  "Mozilla/5.0 (compatible; ScholarshipTrackerSourceCheck/1.0; +https://scholarships-pk.pages.dev/about/)"

// A page that earns a place states the benefit, who can apply, and how to
// apply. These are the words those rules use. They are hints, not a verdict.
const SIGNALS: Record<string, RegExp> = {
  M: /\b(rs\.?|pkr|₨)\s?[\d,]{3,}|\brupees\b|\bamount\b|\bloan\b|\bgrant\b|\bstipend\b|\bcash\b|\bfree\b/i,
  E: /\beligib|\bwho can apply\b|\bmust be\b|\bage (?:is |limit )?\d|\bcnic\b|\bresident of\b|\bregistered\b/i,
  A: /\bapply\b|\bregistration\b|\bportal\b|\bhelpline\b|\bvisit\b.*\boffice\b|\bnadra\b|\bform\b/i,
}

const DEFAULT_KEYWORDS = [
  "kafaalat",
  "sehat",
  "scheme",
  "programme",
  "program",
  "card",
  "subsid",
  "loan",
  "stipend",
  "skill",
  "scholarship",
  "benefit",
  "assistance",
]

// Hosts that served injected pages on the last audit stay out of discovery.
const BLOCKED_PATH = /casino|bet|spinsy|lucky|hulusport|nitro|snack/i

interface ProbeResult {
  entry: ProbeEntry
  status: number | null
  finalUrl: string | null
  bytes: number
  title: string | null
  signals: string[]
  error: string | null
}

interface FoundLink {
  foundOn: string
  url: string
  text: string
  matched: string
}

function decodeEntities(value: string): string {
  return value
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => codePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, digits: string) => codePoint(Number(digits)))
}

function codePoint(value: number): string {
  return Number.isFinite(value) && value >= 0 ? String.fromCodePoint(value) : ""
}

/** Visible text, near enough for a word test. */
export function textOf(html: string): string {
  return decodeEntities(
    html
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<[^>]+>/g, " "),
  )
    .replace(/\s+/g, " ")
    .trim()
}

export function titleOf(html: string): string | null {
  const match = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)
  return match ? decodeEntities(match[1]!).replace(/\s+/g, " ").trim() || null : null
}

export function signalsOf(text: string): string[] {
  return Object.entries(SIGNALS)
    .filter(([, pattern]) => pattern.test(text))
    .map(([name]) => name)
}

function errorOf(err: unknown): string {
  if (err instanceof Error) {
    const cause = (err as { cause?: { code?: string; message?: string } }).cause
    const code = cause?.code ?? cause?.message
    return code ? `${err.message} (${code})` : err.message
  }
  return String(err)
}

async function fetchPage(url: string): Promise<{
  status: number
  finalUrl: string
  body: string
  bytes: number
}> {
  const response = await fetch(url, {
    redirect: "follow",
    headers: { "user-agent": USER_AGENT, accept: "text/html,application/xhtml+xml" },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  })

  const buffer = Buffer.from(await response.arrayBuffer())
  const slice = buffer.subarray(0, MAX_BYTES)
  return {
    status: response.status,
    finalUrl: response.url,
    body: slice.toString("utf8"),
    bytes: buffer.byteLength,
  }
}

async function probe(entry: ProbeEntry): Promise<ProbeResult> {
  try {
    const page = await fetchPage(entry.url)
    const text = textOf(page.body)
    return {
      entry,
      status: page.status,
      finalUrl: page.finalUrl,
      bytes: page.bytes,
      title: titleOf(page.body),
      signals: page.status === 200 ? signalsOf(text) : [],
      error: null,
    }
  } catch (err) {
    return {
      entry,
      status: null,
      finalUrl: null,
      bytes: 0,
      title: null,
      signals: [],
      error: errorOf(err),
    }
  }
}

async function discover(
  index: IndexEntry,
  known: Set<string>,
): Promise<FoundLink[]> {
  const page = await fetchPage(index.url)
  if (page.status !== 200) return []

  const keywords = (index.keywords ?? []).concat(DEFAULT_KEYWORDS).map((word) => word.toLowerCase())
  const host = new URL(page.finalUrl).host
  const found: FoundLink[] = []
  const seen = new Set<string>()

  for (const match of page.body.matchAll(/<a\b[^>]*href=["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    const href = match[1]!
    const label = textOf(match[2]!).slice(0, 80)
    let url: string
    try {
      url = new URL(href, page.finalUrl).toString()
    } catch {
      continue
    }

    const target = new URL(url)
    if (target.host !== host) continue
    if (BLOCKED_PATH.test(target.pathname)) continue
    if (seen.has(url) || known.has(url)) continue

    const haystack = `${target.pathname} ${label}`.toLowerCase()
    const matched = keywords.find((word) => haystack.includes(word))
    if (!matched) continue

    // A bare home page is already known material.
    if (target.pathname === "/" || target.pathname === "") continue

    seen.add(url)
    found.push({ foundOn: index.provider, url, text: label, matched })
  }

  return found
}

function cell(value: string): string {
  return value.replace(/\|/g, "\\|").replace(/\n/g, " ")
}

function report(
  results: ProbeResult[],
  links: FoundLink[],
  discoveryErrors: { provider: string; url: string; error: string }[],
): string {
  const lines: string[] = []
  const today = new Date().toISOString().slice(0, 10)

  lines.push(`# Scheme source health — ${today}`, "")
  lines.push(
    "Fetched by a GitHub runner, not the development machine, so hosts that fail to resolve locally still get a real answer.",
    "",
    "A letter in **Signals** means the page text uses benefit (M), eligibility (E) or application (A) words. It is a hint for a human to read, never a verification.",
    "",
    "## Probe",
    "",
    "| Provider | State | URL | HTTP | Bytes | Signals | Title or error |",
    "| --- | --- | --- | --- | --- | --- | --- |",
  )

  for (const result of results) {
    const status = result.status === null ? "—" : String(result.status)
    const detail =
      result.error !== null
        ? result.error
        : result.finalUrl !== null && result.finalUrl !== result.entry.url
          ? `${result.title ?? ""} → ${result.finalUrl}`
          : (result.title ?? "")
    lines.push(
      `| ${cell(result.entry.provider)} | ${cell(result.entry.state)} | ${cell(result.entry.url)} | ${status} | ${result.bytes} | ${result.signals.join(" ") || "—"} | ${cell(detail)} |`,
    )
  }

  if (links.length > 0) {
    lines.push("", "## Links found on index pages", "")
    lines.push("| Provider | Link | Matched | Label |", "| --- | --- | --- | --- |")
    for (const link of links) {
      lines.push(`| ${cell(link.foundOn)} | ${cell(link.url)} | ${cell(link.matched)} | ${cell(link.text)} |`)
    }
  }

  if (discoveryErrors.length > 0) {
    lines.push("", "## Index pages that could not be read", "")
    for (const failure of discoveryErrors) {
      lines.push(`- ${failure.provider} — ${failure.url} — ${failure.error}`)
    }
  }

  const failed = results.filter((result) => result.status !== 200)
  lines.push(
    "",
    "## Reading this",
    "",
    `- ${results.length} pages probed, ${results.length - failed.length} answered 200, ${failed.length} did not.`,
    "- A 200 with M E A is a candidate for the complete list in `docs/scheme-sources.md`.",
    "- A 200 with a missing letter stays partial: find the page that states that rule, or leave the row out.",
    "- A non-200 here is still not a verdict. Open the page in a browser before dropping a host.",
    "",
  )

  return lines.join("\n")
}

async function main(): Promise<void> {
  const args = new Set(process.argv.slice(2))
  const doProbe = !args.has("--discover")
  const doDiscover = !args.has("--probe")

  let file: CandidateFile
  try {
    file = JSON.parse(readFileSync(CANDIDATES, "utf8")) as CandidateFile
  } catch (err) {
    console.error(`Cannot read ${CANDIDATES}: ${errorOf(err)}`)
    process.exit(1)
  }

  const results: ProbeResult[] = []
  if (doProbe) {
    console.log(`Probing ${file.probe.length} pages...`)
    for (const entry of file.probe) {
      const result = await probe(entry)
      console.log(
        `  ${result.status ?? "ERR"} ${entry.url}${result.error !== null ? ` — ${result.error}` : ""}`,
      )
      results.push(result)
    }
  }

  const links: FoundLink[] = []
  const discoveryErrors: { provider: string; url: string; error: string }[] = []
  if (doDiscover) {
    const known = new Set(file.probe.map((entry) => entry.url))
    console.log(`Reading ${file.index.length} index pages...`)
    for (const index of file.index) {
      try {
        const found = await discover(index, known)
        console.log(`  ${found.length} links on ${index.url}`)
        links.push(...found)
      } catch (err) {
        const message = errorOf(err)
        console.log(`  ERR ${index.url} — ${message}`)
        discoveryErrors.push({ provider: index.provider, url: index.url, error: message })
      }
    }
  }

  const markdown = report(results, links, discoveryErrors)
  mkdirSync(path.dirname(REPORT), { recursive: true })
  writeFileSync(REPORT, markdown)

  const summary = process.env.GITHUB_STEP_SUMMARY
  if (summary) writeFileSync(summary, markdown + "\n", { flag: "a" })

  console.log(`\nWrote ${path.relative(process.cwd(), REPORT)}`)
}

// Only fetch when run as a script, so the helpers can be imported by a test.
if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main()
}
