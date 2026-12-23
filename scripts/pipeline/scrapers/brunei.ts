// Government of Brunei Darussalam Scholarship (mfa.gov.bn). The page carries
// the 2026/2027 opening and closing dates, eligibility, documents and the full
// benefit schedule. The page has its own typos and zero-width characters; the
// scraper keeps verbatim slices after cleaning.
import type { Observation } from "../agent/types"
import { Evidence } from "./evidence"
import { makeDraft, type ScrapeContext, type ScrapeResult, type Scraper } from "./types"
import { cleanLines, hostOf, levelsIn, parseDateIn, type CleanLine } from "./text"

const HOST = "mfa.gov.bn"

function sliceBetween(page: Observation, first: CleanLine, last: CleanLine): string {
  const start = page.text.indexOf(first.raw)
  const endAt = page.text.indexOf(last.raw, start)
  if (start < 0 || endAt < 0) return first.raw
  return page.text.slice(start, endAt + last.raw.length)
}

function buildBrunei(page: Observation, ctx: ScrapeContext): ScrapeResult | null {
  const lines = cleanLines(page.text)
  const inviteLine = lines.find((line) =>
    /^The Ministry of Foreign Affairs is pleased to invite applications for the Government of Brunei Darussalam Scholarship/i.test(
      line.clean,
    ),
  )
  const levelLine = lines.find((line) =>
    /^The Scholarship provides applicants with the opportunity to pursue studies at the Diploma, Undergraduate Degree and Postgraduate Master's Degree level/i.test(
      line.clean,
    ),
  )
  const openLine = lines.find((line) =>
    /will open on 15 December 2025/i.test(line.clean),
  )
  const closeLine = lines.find((line) =>
    /^The closing date for application of the Scholarship is 15 February 2026\.$/i.test(line.clean),
  )
  if (!inviteLine || !levelLine || !openLine || !closeLine) return null

  const evidence = new Evidence([page])
  const title =
    ctx.existing?.title?.trim() ||
    ctx.seed.title.trim() ||
    "Government of Brunei Darussalam Scholarship (BDGS)"
  const provider =
    ctx.existing?.provider?.trim() ||
    ctx.seed.provider.trim() ||
    "Ministry of Foreign Affairs, Brunei Darussalam"

  const details = [
    { type: "paragraph" as const, heading: "About the Scholarship", text: inviteLine.clean },
    { type: "paragraph" as const, heading: "Levels and Institutions", text: levelLine.clean },
  ]
  evidence.add(page, "details", details, sliceBetween(page, inviteLine, levelLine))

  const fundedLevels = levelsIn(levelLine.clean)
  if (fundedLevels.length > 0) evidence.add(page, "fundedLevels", fundedLevels, levelLine.raw)

  const ageLine = lines.find((line) =>
    /^Not exceed the age of 25, for Undergraduate and Diploma programmes/i.test(line.clean),
  )
  const noteLine = lines.find((line) =>
    /^NOTE: The Scholarship is intended primarily for international students/i.test(line.clean),
  )
  const other = [ageLine?.clean, noteLine?.clean].filter(
    (value): value is string => value !== undefined,
  )
  if (ageLine && noteLine) {
    evidence.add(page, "eligibility.other", other, sliceBetween(page, ageLine, noteLine))
  }

  const englishLine = lines.find((line) =>
    /^Be proficient in English with a Credit 6 at GCE/i.test(line.clean),
  )
  const englishValue = "IELTS score of 6.0 or a TOEFL minimum score of 550"
  if (englishLine) evidence.add(page, "eligibility.englishTest", englishValue, englishLine.raw)

  const benefitStart = lines.findIndex((line) =>
    /^exemption from paying tuition fees/i.test(line.clean),
  )
  const benefitLines: CleanLine[] = []
  if (benefitStart >= 0) {
    for (let i = benefitStart; i < lines.length; i += 1) {
      const line = lines[i]!
      benefitLines.push(line)
      if (/^comprehensive insurance cover for the whole duration of the Scholarship\./i.test(line.clean)) {
        break
      }
    }
  }
  const otherBenefits = benefitLines.length > 0
    ? [
        "exemption from paying tuition fees",
        "an economy class air-ticket to Brunei Darussalam",
        "a monthly personal allowance of BND$500.00",
        "a monthly meals allowance of BND$150.00",
        "an annual book allowance of BND$600.00",
        "accommodation at the residential college of the University/ Polytechnic",
        "comprehensive insurance cover for the whole duration of the Scholarship",
      ]
    : []
  if (benefitLines.length > 0) {
    const quote = sliceBetween(page, benefitLines[0]!, benefitLines[benefitLines.length - 1]!)
    evidence.add(page, "funding.type", "fully-funded", quote)
    evidence.add(page, "funding.otherBenefits", otherBenefits, quote)
  }
  const personalLine = lines.find((line) => /^a monthly personal allowance of BND\$500\.00;$/i.test(line.clean))
  if (personalLine) evidence.add(page, "funding.currency", "BND", personalLine.raw)

  const documentPatterns = [
    /^Identification Cards$/i,
    /^Certified true copies of academic qualifications/i,
    /^Certified English translations of supporting documents/i,
    /^Certified true copies of Birth Certificate and Passport\.$/i,
    /^References and recommendations from referees\./i,
  ]
  const documentLines = documentPatterns
    .map((re) => lines.find((line) => re.test(line.clean)))
    .filter((line): line is CleanLine => line !== undefined)
  const documents = documentLines.map((line) => line.clean)
  if (documentLines.length > 0) {
    const quote = sliceBetween(page, documentLines[0]!, documentLines[documentLines.length - 1]!)
    evidence.add(page, "guide.documents", documents, quote)
  }

  const opens = parseDateIn(openLine.clean)
  const deadline = parseDateIn(closeLine.clean)
  const label = "2026/2027"
  evidence.add(page, "cycles[0].label", label, inviteLine.raw)
  if (opens) evidence.add(page, "cycles[0].dates.opens", opens, openLine.raw)
  if (deadline) evidence.add(page, "cycles[0].dates.deadline", deadline, closeLine.raw)

  const draft = makeDraft({
    title,
    provider,
    providerType: "gov",
    country: ctx.existing?.country ?? "Brunei Darussalam",
    fundedLevels,
    eligibility: {
      englishTest: englishLine ? englishValue : null,
      other,
    },
    funding: {
      type: benefitLines.length > 0 ? "fully-funded" : "unknown",
      currency: personalLine ? "BND" : null,
      otherBenefits,
    },
    guide: { documents },
    details,
    cycles: [
      {
        label,
        status: null,
        dates: { opens, deadline, resultsDate: null, studyStart: null },
        apply: { url: null, portalName: null, fee: null },
      },
    ],
  })
  return { draft, support: evidence.list() }
}

export const bruneiScraper: Scraper = {
  id: "brunei",
  hosts: [HOST],
  sourceIds: ["brunei-darussalam-government-scholarship"],
  async scrape(ctx) {
    const page = ctx.pages.find((candidate) =>
      /(?:^|\.)mfa\.gov\.bn$/i.test(hostOf(candidate.finalUrl || candidate.url)),
    )
    if (!page) return null
    return buildBrunei(page, ctx)
  },
}
