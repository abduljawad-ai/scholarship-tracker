// Fauji Foundation educational stipend page (fauji.org.pk/stipend.php).
// The page states the online application window for session 2026-27, the
// online portal URL, and the stipend scheme's scope. No grade list is given.
import type { Observation } from "../agent/types"
import { Evidence } from "./evidence"
import { makeDraft, type ScrapeContext, type ScrapeResult, type Scraper } from "./types"
import { linesOf, parseDateIn } from "./text"

const HOST = "fauji.org.pk"

interface ContentLine {
  raw: string
  clean: string
}

function cleanLine(raw: string): string {
  return raw
    .replace(/[\u200B\uFEFF]/g, "")
    .replace(/\s+/g, " ")
    .trim()
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname
  } catch {
    return ""
  }
}

function dateRange(quote: string): { opens: string | null; deadline: string | null } {
  const parts = quote.split(/\s+to\s+/i)
  if (parts.length < 2) return { opens: null, deadline: null }
  return {
    opens: parseDateIn(parts[0]!),
    deadline: parseDateIn(parts.slice(1).join(" to ")),
  }
}

function buildFauji(page: Observation, ctx: ScrapeContext): ScrapeResult | null {
  const hits = linesOf(page.text)
  const lines: ContentLine[] = hits.map((hit) => ({ raw: hit.line, clean: cleanLine(hit.line) }))
  if (!lines.some((line) => /^Stipend Calendar$/i.test(line.clean))) return null
  const scheme = lines.find((line) => /Fauji Foundation Educational Stipend Scheme/i.test(line.clean))
  if (!scheme) return null

  const evidence = new Evidence([page])
  const title =
    ctx.existing?.title?.trim() || ctx.seed.title.trim() || "Fauji Foundation Educational Stipend Scheme"
  const provider = ctx.existing?.provider?.trim() || ctx.seed.provider.trim() || "Fauji Foundation"

  evidence.add(page, "funding.type", "stipend", scheme.raw)

  // The application window is split across two lines in the announcement.
  let rangeQuote: string | null = null
  let rangeLine: ContentLine | null = null
  for (let i = 0; i < hits.length - 1; i += 1) {
    const first = cleanLine(hits[i]!.line)
    const second = cleanLine(hits[i + 1]!.line)
    if (!/from 1st Oct$/i.test(first)) continue
    if (!/^2026 to 31st May 2027\.?$/i.test(second)) continue
    rangeLine = { raw: `${hits[i]!.line}\n${hits[i + 1]!.line}`, clean: `${first} ${second}` }
    rangeQuote = rangeLine.raw
    break
  }
  const dates = rangeQuote ? dateRange(rangeQuote) : { opens: null, deadline: null }

  const announcementLine = lines.find((line) =>
    /upcoming session 2026-27 wef 1 October 2026 onward/i.test(line.clean),
  )
  const labelMatch = announcementLine?.clean.match(/session (\d{4})-(\d{2})/i)
  const label = labelMatch ? `${labelMatch[1]}-${labelMatch[2]}` : null
  if (label && announcementLine) evidence.add(page, "cycles[0].label", label, announcementLine.raw)
  if (rangeLine) {
    if (dates.opens) evidence.add(page, "cycles[0].dates.opens", dates.opens, rangeLine.raw)
    if (dates.deadline) evidence.add(page, "cycles[0].dates.deadline", dates.deadline, rangeLine.raw)
  }

  const urlSource = announcementLine ?? lines.find((line) => /https:\/\/stipend\.fauji\.org\.pk/i.test(line.clean)) ?? null
  const url = urlSource?.clean.match(/https:\/\/[^\s"'<>]+/i)?.[0]?.replace(/[.,;)]+$/, "") ?? null
  const applyOpen = dates.deadline === null || dates.deadline >= ctx.today
  if (url && urlSource && applyOpen) {
    evidence.add(page, "cycles[0].apply.url", url, urlSource.raw)
  }

  const draft = makeDraft({
    title,
    provider,
    providerType: "foundation",
    country: "Pakistan",
    funding: { type: "stipend" },
    cycles: [
      {
        label,
        status: null,
        dates: { opens: dates.opens, deadline: dates.deadline, resultsDate: null, studyStart: null },
        apply: {
          url: url && applyOpen ? url : null,
          portalName: null,
          fee: null,
        },
      },
    ],
  })
  return { draft, support: evidence.list() }
}

export const faujiScraper: Scraper = {
  id: "fauji",
  hosts: [HOST],
  async scrape(ctx) {
    const page = ctx.pages.find((candidate) => {
      const host = hostOf(candidate.finalUrl || candidate.url)
      return /(?:^|\.)fauji\.org\.pk$/i.test(host)
    })
    if (!page) return null
    return buildFauji(page, ctx)
  },
}
