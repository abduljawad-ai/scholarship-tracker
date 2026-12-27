// IBA pages: the Sukkur IBA NTHP landing page, the IBA Karachi NTHP
// orientation page, and the IBA Karachi Office of Financial Assistance page.
// The host carries unrelated programmes, so the registry selects this scraper
// by source id and the scraper picks the page by its own URL and marker lines.
import type { Observation } from "../agent/types"
import { Evidence } from "./evidence"
import { makeDraft, type ScrapeContext, type ScrapeResult, type Scraper } from "./types"
import { linesOf, parseDateIn } from "./text"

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
    return new URL(url).hostname.toLowerCase()
  } catch {
    return ""
  }
}

function pathOf(url: string): string {
  try {
    return new URL(url).pathname.toLowerCase()
  } catch {
    return ""
  }
}

function contentLines(page: Observation): ContentLine[] {
  return linesOf(page.text).map((hit) => ({ raw: hit.line, clean: cleanLine(hit.line) }))
}

function findLine(lines: ContentLine[], re: RegExp): ContentLine | null {
  return lines.find((line) => re.test(line.clean)) ?? null
}

function isCurrentWindow(opens: string | null, deadline: string | null, today: string): boolean {
  if (deadline !== null && deadline < today) return false
  if (opens !== null && opens > today) return true
  return true
}

function buildSukkur(page: Observation, ctx: ScrapeContext): ScrapeResult | null {
  const lines = contentLines(page)
  const award = findLine(lines, /announces fully funded scholarships/i)
  if (!award) return null
  if (!lines.some((line) => /NTHP 2027 Sukkur IBA University|OGDC - National Talent Hunt Program/i.test(line.clean))) {
    return null
  }

  const evidence = new Evidence([page])
  const title =
    ctx.existing?.title?.trim() ||
    ctx.seed.title.trim() ||
    "OGDC National Talent Hunt Program (NTHP)"
  const provider =
    ctx.existing?.provider?.trim() ||
    ctx.seed.provider.trim() ||
    "Sukkur IBA University and Oil & Gas Development Company (OGDC)"

  const levels = ["bachelor"]
  evidence.add(page, "fundedLevels", levels, award.raw)
  evidence.add(page, "funding.type", "fully-funded", award.raw)
  const other = ["Students from selected districts", "Selected through entrance test"]
  evidence.add(page, "eligibility.other", other, award.raw)

  const labelLine = findLine(lines, /OGDC National Talent Hunt Program 2027|NTHP 2027 Sukkur IBA University/i)
  const label = labelLine?.clean.match(/\b(20\d{2})\b/)?.[1] ?? null
  if (label && labelLine) evidence.add(page, "cycles[0].label", label, labelLine.raw)

  const openLine = findLine(lines, /^ADMISSION OPEN NOW!?$/i)
  const status = openLine ? "open" : null
  if (status && openLine) evidence.add(page, "cycles[0].status", status, openLine.raw)

  const draft = makeDraft({
    title,
    provider,
    providerType: "university",
    country: "Pakistan",
    fundedLevels: levels,
    eligibility: { other },
    funding: { type: "fully-funded" },
    cycles: [
      {
        label,
        status,
        dates: { opens: null, deadline: null, resultsDate: null, studyStart: null },
        apply: { url: null, portalName: null, fee: null },
      },
    ],
  })
  return { draft, support: evidence.list() }
}

function buildKarachiNthp(page: Observation, ctx: ScrapeContext): ScrapeResult | null {
  const lines = contentLines(page)
  if (!lines.some((line) => /National Talent Hunt Orientation Program - IBA Karachi/i.test(line.clean))) {
    return null
  }
  const funded = findLine(lines, /funded, three-week orientation/i)
  if (!funded) return null

  const evidence = new Evidence([page])
  const title =
    ctx.existing?.title?.trim() ||
    ctx.seed.title.trim() ||
    "National Talent Hunt Program (NTHP)"
  const provider =
    ctx.existing?.provider?.trim() ||
    ctx.seed.provider.trim() ||
    "Institute of Business Administration (IBA) Karachi"

  const levels = ["bachelor"]
  evidence.add(page, "fundedLevels", levels, funded.raw)

  const marksLine = findLine(lines, /80% or above marks in the HSSC-I examination/i)
  const stages = marksLine ? ["intermediate"] : []
  if (marksLine) {
    evidence.add(page, "applicantStages", stages, marksLine.raw)
    evidence.add(page, "eligibility.minMarks", "80%", marksLine.raw)
  }
  const other: string[] = []
  const deserving = findLine(lines, /^Be financially deserving\.?$/i)
  if (deserving) {
    other.push("Financially deserving")
    evidence.add(page, "eligibility.other", other, deserving.raw)
  }
  const passed = findLine(lines, /Have passed HSSC-I from a recognized Board/i)
  if (passed) {
    other.push("Have passed HSSC-I from a recognized Board of Secondary Education in Pakistan")
    evidence.add(page, "eligibility.other", other, passed.raw)
  }

  const freeTraining = findLine(lines, /^Selected candidates will receive free training, study materials, and resources\.?$/i)
  const orientation = findLine(lines, /academic coaching, aptitude test preparation, counselling, and mock examinations/i)
  const otherBenefits: string[] = []
  if (freeTraining) {
    otherBenefits.push("Free training, study materials, and resources")
    evidence.add(page, "funding.otherBenefits", otherBenefits, freeTraining.raw)
  }
  if (orientation) {
    otherBenefits.push("Academic coaching, aptitude test preparation, counselling, and mock examinations")
    evidence.add(page, "funding.otherBenefits", otherBenefits, orientation.raw)
  }

  // Two admission cycles are stated in the FAQ. Read the dates and the apply
  // URL from each cycle's own answer lines.
  const cycles: ScrapeResult["draft"]["cycles"] = []
  const questionRe = /When can I apply for the IBA National Talent Hunt Program \(NTHP\) Orientation\b.*Admission Cycle (\d{4})/i
  for (let i = 0; i < lines.length; i += 1) {
    const match = lines[i]!.clean.match(questionRe)
    if (!match) continue
    const label = match[1]!
    const answer = lines.slice(i + 1, i + 8)
    const rangeLine = answer.find((line) => /will be open from .+? to .+?\./i.test(line.clean))
    if (!rangeLine) continue
    const range = rangeLine.clean.match(/open from (.+?) to (.+?)\./i)
    const opens = range ? parseDateIn(range[1]!) : null
    const deadline = range ? parseDateIn(range[2]!) : null
    const resultsLine = answer.find((line) => /selected students will be notified.*by\b/i.test(line.clean))
    const resultsDate = resultsLine ? parseDateIn(resultsLine.clean) : null
    const urlLine = answer.find((line) => /^https:\/\/\S+$/i.test(line.clean))
    const url = urlLine?.clean.replace(/[.,;)]+$/, "") ?? null

    const index = cycles.length
    evidence.add(page, `cycles[${index}].label`, label, lines[i]!.raw)
    if (opens) evidence.add(page, `cycles[${index}].dates.opens`, opens, rangeLine.raw)
    if (deadline) evidence.add(page, `cycles[${index}].dates.deadline`, deadline, rangeLine.raw)
    if (resultsDate && resultsLine) {
      evidence.add(page, `cycles[${index}].dates.resultsDate`, resultsDate, resultsLine.raw)
    }
    if (url && urlLine && isCurrentWindow(opens, deadline, ctx.today)) {
      evidence.add(page, `cycles[${index}].apply.url`, url, urlLine.raw)
    }
    cycles.push({
      label,
      status: null,
      dates: { opens, deadline, resultsDate, studyStart: null },
      apply: {
        url: url && isCurrentWindow(opens, deadline, ctx.today) ? url : null,
        portalName: null,
        fee: null,
      },
    })
  }
  if (cycles.length === 0) return null

  const draft = makeDraft({
    title,
    provider,
    providerType: "university",
    country: "Pakistan",
    fundedLevels: levels,
    applicantStages: stages,
    eligibility: {
      minMarks: marksLine ? "80%" : null,
      other,
    },
    funding: { otherBenefits },
    cycles,
  })
  return { draft, support: evidence.list() }
}


interface LocatedDate {
  date: string
  quote: string
}

/** Find a label line and the first dated line after it, keeping both verbatim. */
function dateAfterLabel(lines: ContentLine[], labelRe: RegExp): LocatedDate | null {
  for (let i = 0; i < lines.length; i += 1) {
    if (!labelRe.test(lines[i]!.clean)) continue
    for (let j = i + 1; j < Math.min(i + 4, lines.length); j += 1) {
      const date = parseDateIn(lines[j]!.clean)
      if (date) {
        return { date, quote: `${lines[i]!.raw}\n${lines[j]!.raw}` }
      }
    }
  }
  return null
}

/**
 * The application-process pages carry the actual key dates. The FAQ answer
 * for cycle 2027 has a typo ("15 December 2027") and the cycle 2028 FAQ omits
 * its deadline, so those pages take precedence when they are in the read set.
 */
function buildKarachiProcess(ctx: ScrapeContext): ScrapeResult | null {
  const faqPage = ctx.pages.find((page) => {
    const host = hostOf(page.finalUrl || page.url)
    const path = pathOf(page.finalUrl || page.url)
    return (
      host.endsWith("iba.edu.pk") &&
      !path.includes("financialassistance") &&
      /National Talent Hunt Orientation Program - IBA Karachi/i.test(page.text)
    )
  })
  const page2027 = ctx.pages.find((page) =>
    pathOf(page.finalUrl || page.url).includes("application-process-fall2027"),
  )
  const page2028 = ctx.pages.find((page) =>
    pathOf(page.finalUrl || page.url).includes("application-process-fall2028"),
  )
  if (!page2027 && !page2028) return null

  const base = faqPage ? buildKarachiNthp(faqPage, ctx) : null
  if (!base) return null

  const cycles = base.draft.cycles.map((cycle) => ({
    ...cycle,
    status: null,
    dates: { ...cycle.dates },
    apply: { ...cycle.apply },
  }))
  const cycleFor = (label: string) => cycles.find((cycle) => cycle.label === label)

  const extra = new Evidence(ctx.pages)
  const overridden = new Set<string>()

  const override = (
    label: string,
    field: "opens" | "deadline" | "resultsDate" | "studyStart",
    located: LocatedDate | null,
    page: Observation | null,
  ): void => {
    const cycle = cycleFor(label)
    if (!cycle) return
    const index = cycles.indexOf(cycle)
    const path = `cycles[${index}].dates.${field}`
    if (!located || !page) return
    cycle.dates[field] = located.date
    overridden.add(path)
    extra.add(page, path, located.date, located.quote)
  }

  if (page2027) {
    const lines = contentLines(page2027)
    override(
      "2027",
      "deadline",
      dateAfterLabel(lines, /One-page Pre-Application Form Open/i),
      page2027,
    )
    override(
      "2027",
      "resultsDate",
      dateAfterLabel(lines, /Selected Students will be notified via email/i),
      page2027,
    )
    override(
      "2027",
      "studyStart",
      dateAfterLabel(lines, /Commencement of the Online Classes/i),
      page2027,
    )
  }
  if (page2028) {
    const lines = contentLines(page2028)
    override(
      "2028",
      "deadline",
      dateAfterLabel(lines, /Stage 1:? One-page Pre-Application Form Deadline/i),
      page2028,
    )
    // The cycle 2028 FAQ answer covers Stage 2 dates, not one result date.
    const cycle2028 = cycleFor("2028")
    if (cycle2028) {
      const index = cycles.indexOf(cycle2028)
      cycle2028.dates.resultsDate = null
      overridden.add(`cycles[${index}].dates.resultsDate`)
    }
  }

  const baseSupport = base.support.filter((fact) => !overridden.has(fact.field))
  return {
    draft: { ...base.draft, cycles },
    support: [...baseSupport, ...extra.list()],
  }
}

function buildKarachiFinancial(page: Observation, ctx: ScrapeContext): ScrapeResult | null {
  const lines = contentLines(page)
  const programs = findLine(lines, /four principal programs/i)
  if (!programs) return null
  if (!lines.some((line) => /Office of Financial Assistance - IBA Karachi/i.test(line.clean))) {
    return null
  }

  const evidence = new Evidence([page])
  const title =
    ctx.existing?.title?.trim() ||
    ctx.seed.title.trim() ||
    "IBA Karachi Financial Assistance Program"
  const provider =
    ctx.existing?.provider?.trim() ||
    ctx.seed.provider.trim() ||
    "Institute of Business Administration (IBA) Karachi"

  const otherBenefits = [
    "Fee Installment Plan",
    "Qarz-e-Hasna (interest-free loans)",
    "Need-based scholarships",
    "Bridge financing",
  ]
  evidence.add(page, "funding.otherBenefits", otherBenefits, programs.raw)

  const eligibilityLine = findLine(lines, /Each program has specific eligibility criteria/i)
  const other = eligibilityLine
    ? ["Each program sets its own eligibility criteria"]
    : []
  if (eligibilityLine && other.length > 0) {
    evidence.add(page, "eligibility.other", other, eligibilityLine.raw)
  }

  const draft = makeDraft({
    title,
    provider,
    providerType: "university",
    country: "Pakistan",
    funding: { otherBenefits },
    eligibility: { other },
    cycles: [
      {
        label: null,
        status: null,
        dates: { opens: null, deadline: null, resultsDate: null, studyStart: null },
        apply: { url: null, portalName: null, fee: null },
      },
    ],
  })
  return { draft, support: evidence.list() }
}

export const ibaScraper: Scraper = {
  id: "iba",
  hosts: ["iba.edu.pk", "iba-suk.edu.pk"],
  sourceIds: [
    "sukkur-iba-nthp",
    "iba-karachi-nthp",
    "iba-karachi-financial-assistance",
  ],
  async scrape(ctx) {
    // Application-process pages take precedence over the FAQ when present.
    const process = buildKarachiProcess(ctx)
    if (process) return process

    for (const page of ctx.pages) {
      const host = hostOf(page.finalUrl || page.url)
      const path = pathOf(page.finalUrl || page.url)
      if (host.endsWith("iba-suk.edu.pk")) {
        const result = buildSukkur(page, ctx)
        if (result) return result
      }
      if (host.endsWith("iba.edu.pk")) {
        if (path.includes("financialassistance") || /Office of Financial Assistance - IBA Karachi/i.test(page.text)) {
          const result = buildKarachiFinancial(page, ctx)
          if (result) return result
        }
        if (path.includes("nthp") || /National Talent Hunt Orientation Program - IBA Karachi/i.test(page.text)) {
          const result = buildKarachiNthp(page, ctx)
          if (result) return result
        }
      }
    }
    return null
  },
}
