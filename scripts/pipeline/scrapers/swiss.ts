// Swiss Government Excellence Scholarships (sbfi.admin.ch). The page carries
// the 2027-2028 overview, the age and Master's requirements, the CHF monthly
// funding, and the 20 August 2026 opening date. Country deadlines are published
// separately and are not on this page.
import type { Observation } from "../agent/types"
import { Evidence } from "./evidence"
import { makeDraft, type ScrapeContext, type ScrapeResult, type Scraper } from "./types"
import { cleanLines, hostOf, parseDateIn } from "./text"

const HOST = "sbfi.admin.ch"

function buildSwiss(page: Observation, ctx: ScrapeContext): ScrapeResult | null {
  const lines = cleanLines(page.text)
  const overviewLine = lines.find((line) =>
    /^Each year the Swiss Confederation awards Government Excellence Scholarships/i.test(line.clean),
  )
  const titleLine = lines.find((line) =>
    /^Swiss Government Excellence Scholarships 2027/i.test(line.clean),
  )
  if (!overviewLine || !titleLine) return null

  const evidence = new Evidence([page])
  const title =
    ctx.existing?.title?.trim() || ctx.seed.title.trim() || "Swiss Government Excellence Scholarships"
  const provider =
    ctx.existing?.provider?.trim() ||
    ctx.seed.provider.trim() ||
    "State Secretariat for Education, Research and Innovation (SERI)"

  const details = [
    { type: "paragraph" as const, heading: "Overview", text: overviewLine.clean },
  ]
  evidence.add(page, "details", details, overviewLine.raw)

  const aboutLine = lines.find((line) =>
    /^Swiss Government Excellence Scholarships are mainly intended for talented early career researchers/i.test(
      line.clean,
    ),
  )
  if (aboutLine) {
    evidence.add(page, "eligibility.minDegree", "master", aboutLine.raw)
  }
  const ageLine = lines.find((line) => /\(max\. age: 35 \/ funding: CHF 2450\.--\/month\)/i.test(line.clean))
  if (ageLine) {
    evidence.add(page, "eligibility.ageMax", 35, ageLine.raw)
    evidence.add(page, "funding.type", "stipend", ageLine.raw)
    evidence.add(page, "funding.monthlyStipend", 2450, ageLine.raw)
    evidence.add(page, "funding.currency", "CHF", ageLine.raw)
  }

  const supervisorLine = lines.find((line) =>
    /Prerequisite: the scholarship application must be backed by an academic supervisor in Switzerland/i.test(
      line.clean,
    ),
  )
  const other: string[] = []
  if (aboutLine) {
    const sentence = "The scholarship programme is currently open to applicants from 183 countries."
    if (aboutLine.clean.includes(sentence)) other.push(sentence)
  }
  if (supervisorLine) {
    const match = supervisorLine.clean.match(
      /Prerequisite: the scholarship application must be backed by an academic supervisor in Switzerland who is willing to direct and guide the applicant’s proposed research\./,
    )
    if (match) other.push(match[0])
  }
  if (other.length > 0 && aboutLine) {
    const start = page.text.indexOf(aboutLine.raw)
    const endAt = supervisorLine ? page.text.indexOf(supervisorLine.raw, start) : -1
    const quote =
      supervisorLine && start >= 0 && endAt >= 0
        ? page.text.slice(start, endAt + supervisorLine.raw.length)
        : aboutLine.raw
    evidence.add(page, "eligibility.other", other, quote)
  }

  const freeLine = lines.find((line) =>
    /Please note that the application for a Swiss Government Scholarship is free of charge\./i.test(
      line.clean,
    ),
  )
  const freeSentence =
    "Please note that the application for a Swiss Government Scholarship is free of charge."
  const otherBenefits = freeLine ? [freeSentence] : []
  if (freeLine) evidence.add(page, "funding.otherBenefits", otherBenefits, freeSentence)

  const openLine = lines.find((line) =>
    /^Applications are open starting August 20, 2026\./i.test(line.clean),
  )
  const opens = openLine ? parseDateIn(openLine.clean) : null
  if (openLine && opens) evidence.add(page, "cycles[0].dates.opens", opens, openLine.raw)
  const label = "2027 – 2028"
  evidence.add(page, "cycles[0].label", label, titleLine.raw)

  const draft = makeDraft({
    title,
    provider,
    providerType: "gov",
    country: ctx.existing?.country ?? "Switzerland",
    eligibility: {
      ageMax: ageLine ? 35 : null,
      minDegree: aboutLine ? "master" : null,
      other,
    },
    funding: {
      type: ageLine ? "stipend" : "unknown",
      monthlyStipend: ageLine ? 2450 : null,
      currency: ageLine ? "CHF" : null,
      otherBenefits,
    },
    details,
    cycles: [
      {
        label,
        status: null,
        dates: { opens, deadline: null, resultsDate: null, studyStart: null },
        apply: { url: null, portalName: null, fee: null },
      },
    ],
  })
  return { draft, support: evidence.list() }
}

export const swissScraper: Scraper = {
  id: "swiss",
  hosts: [HOST],
  sourceIds: ["swiss-government-excellence-scholarships"],
  async scrape(ctx) {
    const page = ctx.pages.find((candidate) =>
      /(?:^|\.)sbfi\.admin\.ch$/i.test(hostOf(candidate.finalUrl || candidate.url)),
    )
    if (!page) return null
    return buildSwiss(page, ctx)
  },
}
