// Deterministic data repair for the 26 December 2026 trust review.
// Run with: npx tsx scripts/pipeline/repair-2026-12-26.ts
//
// 1. A missing tuition fact was coerced to false by an old schema default.
//    Without a supporting research fact, the only honest value is null.
// 2. IBA NTHP cycle dates came from a FAQ typo; the official application
//    process pages carry the real key dates.
// 3. HEC CGSP was missing its portal URL, eligibility detail, funding and
//    required documents from the official CGSP pages.
// 4. The duplicate Type-A record is the same programme as the bilateral CGSP.
import { existsSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs"
import path from "node:path"
import { reconcileCycleStatuses } from "../../src/lib/cycle-status"
import { parseProgram, type Cycle, type Program } from "../../src/lib/schema"
import { cleanCycles, cleanGuideList } from "./clean"

const ROOT = process.cwd()
const PROGRAMS = path.join(ROOT, "src/data/programs")
const TODAY = "2026-12-26"
const UPDATED = new Date().toISOString()

function read(file: string): Program {
  return parseProgram(JSON.parse(readFileSync(file, "utf8")))
}

function write(program: Program): void {
  const file = path.join(PROGRAMS, `${program.programId}.json`)
  writeFileSync(file, `${JSON.stringify(program, null, 2)}\n`)
}

function repairAllTuition(): number {
  let changed = 0
  for (const name of readdirSync(PROGRAMS).filter((entry) => entry.endsWith(".json"))) {
    const file = path.join(PROGRAMS, name)
    const program = read(file)
    if (program.funding.tuitionCovered !== false) continue
    // No published programme has a research support fact saying tuition is
    // not covered. The old false values were a schema default, not evidence.
    program.funding.tuitionCovered = null
    program.lastUpdated = UPDATED
    write(program)
    changed += 1
  }
  return changed
}

function repairIba(): void {
  const file = path.join(PROGRAMS, "iba-karachi-nthp.json")
  if (!existsSync(file)) return
  const program = read(file)
  const cycles: Cycle[] = program.cycles.map((cycle) => {
    if (cycle.cycleId === "2027") {
      return {
        ...cycle,
        dates: {
          ...cycle.dates,
          opens: "2026-10-07",
          deadline: "2026-12-15",
          resultsDate: "2027-02-01",
        },
      }
    }
    if (cycle.cycleId === "2028") {
      return {
        ...cycle,
        dates: {
          ...cycle.dates,
          opens: "2026-10-07",
          deadline: "2027-02-01",
          resultsDate: null,
        },
      }
    }
    return cycle
  })
  const sources = [
    ...program.sources.filter(
      (source) =>
        !source.url.includes("application-process-fall2027") &&
        !source.url.includes("application-process-fall2028"),
    ),
    {
      url: "https://nthp.iba.edu.pk/application-process-fall2027.php",
      title: "Application Process Fall 2027 - IBA National Talent Hunt Program",
      lastVerified: TODAY,
    },
    {
      url: "https://nthp.iba.edu.pk/application-process-fall2028.php",
      title: "Application Process Fall 2028 - IBA National Talent Hunt Program",
      lastVerified: TODAY,
    },
  ]
  const merged: Program = {
    ...program,
    sources: sources.map((source) =>
      source.url === "https://nthp.iba.edu.pk/" ? { ...source, lastVerified: TODAY } : source,
    ),
    cycles: reconcileCycleStatuses(cycles, TODAY),
    lastUpdated: UPDATED,
  }
  write(merged)
}

function repairCgsp(): void {
  const file = path.join(PROGRAMS, "hec-chinese-government-scholarship-bilateral.json")
  if (!existsSync(file)) return
  const program = read(file)
  const base = "https://www.hec.gov.pk/english/scholarshipsgrants/lao/CGSP/Pages/"
  const sources = [
    {
      url: `${base}default.aspx`,
      title: "Chinese Government Scholarship Program 2027-28 - HEC",
      lastVerified: TODAY,
    },
    {
      url: `${base}Eligibility-Criteria.aspx`,
      title: "Chinese Government Scholarship Program - Eligibility Criteria",
      lastVerified: TODAY,
    },
    {
      url: `${base}Financial-Coverage.aspx`,
      title: "Chinese Government Scholarship Program - Financial Coverage",
      lastVerified: TODAY,
    },
    {
      url: `${base}How-to-Apply.aspx`,
      title: "Chinese Government Scholarship Program - How to Apply",
      lastVerified: TODAY,
    },
    {
      url: `${base}Required-Documents.aspx`,
      title: "Chinese Government Scholarship Program - Required Documents",
      lastVerified: TODAY,
    },
    {
      url: `${base}Program-Offered.aspx`,
      title: "Chinese Government Scholarship Program - Program Offered",
      lastVerified: TODAY,
    },
    {
      url: "https://www.hec.gov.pk/english/HECAnnouncements/Pages/CGS.aspx",
      title: "HEC Announcements Chinese Government Scholarship Program 2027-28",
      lastVerified: TODAY,
    },
  ]
  const cycles: Cycle[] = program.cycles.map((cycle) => ({
    ...cycle,
    dates: {
      opens: cycle.dates.opens,
      deadline: "2027-01-05",
      resultsDate: cycle.dates.resultsDate,
      studyStart: cycle.dates.studyStart,
    },
    apply: {
      ...cycle.apply,
      url: "https://scholarship.hec.gov.pk",
      portalName: "HEC Scholarship Portal",
    },
  }))
  const updated: Program = {
    ...program,
    officialUrl: `${base}default.aspx`,
    eligibility: {
      ...program.eligibility,
      minDegree: "intermediate",
      ageMax: null,
      other: [
        "Applicants must be Pakistani/AJ&K national. Dual nationality holders are not eligible to apply.",
        "Applicants must be in good health.",
        "Applicants with incomplete degrees on closing date of application are not allowed to apply.",
        "Applicants for Undergraduate/Bachelors program must have intermediate/A-level/FA-FSC (12 years) of education and be under the age of 25 at the time of application.",
        "Applicants for Masters program must have a Bachelors degree (16 years) and be under the age of 35 at the time of application.",
        "Applicants for PhD/Doctoral program must have a Masters degree MS/MPhil and be under the age of 40 years at the time of application.",
        "Meet the application requirement as prescribed on China Scholarship Council website & portal.",
        "Meet the admission requirements of the applied universities in terms of academic eligibility, language proficiency and other relevant criteria.",
        "Applicants may not be a recipient of any other type(s) of scholarship.",
        "HEC reserves the right to change/modify the nomination criteria as per the requirements under defined policy.",
        "All applicants are required to provide USAT or HAT score (USAT for undergraduate and HAT for Masters/PhD). Without providing minimum HAT or USAT test score (50 out of 100), applications will not be considered for further process. The test validity for HAT is 02 years and USAT is 01 year.",
        "Kindly register for the upcoming USAT/HAT test before 22 November 2026 by visiting etc.hec.gov.pk",
        "Only applications marked as submitted on HEC scholarship portal will be considered for nominations process; saved applications will not be considered.",
        "China Scholastic Competency Assessment (CSCA) is mandatory for all applicants seeking admission in undergraduate programs in China.",
      ],
    },
    funding: {
      type: "fully-funded",
      tuitionCovered: true,
      monthlyStipend: null,
      currency: null,
      otherBenefits: [
        "Tuition: Fully funded by the host university, covering education, administration and health insurance costs.",
        "Accommodation: Free university dormitory or accommodation subsidy.",
        "Stipend: Monthly stipend as per Chinese Government Scholarship policy.",
        "Travel: To be borne by the awardee.",
        "There is no application fee for the scholarship program; applicants are only required to pay the USAT/HAT test registration fee.",
      ],
    },
    guide: {
      steps: [
        "Apply online via HEC Portal: https://scholarship.hec.gov.pk (after completing your profile, select “Learning Opportunities Abroad”)",
        "Submit your application and retain a signed printed copy for applicant record.",
        "Update your HEC profile with a valid and operational email address and contact number before applying.",
        "Apply online via CSC Portal: https://www.campuschina.org — Program Category Type A, Agency Number 5861 (HEC/Pakistan)",
        "Download and sign the completed CSC application form for your record.",
        "Register for the ETC USAT/HAT test at https://etc.hec.gov.pk/ (registration deadline 22 November 2026).",
        "Both HEC and CSC applications are mandatory. Failure to submit on both portals will result in disqualification.",
        "For undergraduate studies, the CSCA assessment test is mandatory. Submit a valid CSCA score report obtained after 1 March 2025; if you do not have one, register for the CSCA exam in November, December or January 2027.",
        "Do not send hard copies to HEC or the Chinese Embassy. Hard copies are not required at this stage.",
      ],
      documents: [
        "Notarized educational documents, CNIC, domicile, birth certificate and equivalence certificates (IBCC/HEC if applicable).",
        "Study Plan or Research Proposal in English or Chinese (Undergraduate: minimum 200 words; Masters: minimum 800 words; PhD: minimum 800 words).",
        "Language proficiency proof (IELTS/TOEFL/HSK where applicable).",
        "Copy of valid passport (valid till 1 March 2028).",
        "Foreigner Physical Examination Form (including blood test results, valid for 6 months).",
        "Police Clearance Certificate (issued within 6 months before deadline).",
        "Pre-admission letter from a Chinese university (optional but preferred for Masters/PhD).",
        "Two letters of recommendation (Masters/PhD only).",
        "NOC from employer (if employed).",
        "Legal guardian documents (if under 18).",
      ],
      tips: [
        "Read the advertisement carefully and completely before applying.",
        "Use Firefox or Internet Explorer 11 for the CSC portal.",
      ],
      timeline: [
        "HEC scholarship portal deadline: Tuesday, 05 January 2027 (04:00 PM Pakistan Standard Time)",
      ],
    },
    cycles: reconcileCycleStatuses(cycles, TODAY),
    sources,
    lastUpdated: UPDATED,
  }
  write(updated)
}

function removeDuplicateTypeA(): boolean {
  const duplicate = path.join(PROGRAMS, "chinese-government-scholarship-programme-type-a-for-academic-2026.json")
  if (!existsSync(duplicate)) return false
  unlinkSync(duplicate)
  return true
}

const DUPLICATES: Array<{ duplicate: string; canonical: string }> = [
  {
    duplicate: "federal-commission-for-scholarships-for-foreign-students-fcs-2026",
    canonical: "state-secretariat-for-education-research-and-innovation-seri",
  },
  {
    duplicate: "funding-knight-hennessy-scholars-at-stanford-university-2026",
    canonical: "knight-hennessy-scholars-stanford",
  },
  {
    duplicate: "gates-cambridge-trust-bill-melinda-gates-foundation",
    canonical: "gates-cambridge-scholarship",
  },
]

function union<T>(first: T[], second: T[], key: (item: T) => string): T[] {
  const seen = new Set(first.map(key))
  const result = [...first]
  for (const item of second) {
    const itemKey = key(item)
    if (seen.has(itemKey)) continue
    seen.add(itemKey)
    result.push(item)
  }
  return result
}

function mergeCyclesById(first: Cycle[], second: Cycle[]): Cycle[] {
  const cycles = first.map((cycle) => ({
    ...cycle,
    dates: { ...cycle.dates },
    apply: { ...cycle.apply },
  }))
  for (const incoming of second) {
    const index = cycles.findIndex((cycle) => cycle.cycleId === incoming.cycleId)
    if (index < 0) {
      cycles.push(incoming)
      continue
    }
    const current = cycles[index]!
    for (const field of ["opens", "deadline", "resultsDate", "studyStart"] as const) {
      if (current.dates[field] === null && incoming.dates[field] !== null) {
        current.dates[field] = incoming.dates[field]
      }
    }
    if (current.apply.url === null && incoming.apply.url !== null) {
      current.apply = { ...incoming.apply }
    }
  }
  return cycles
}

function mergeProgram(canonical: Program, duplicate: Program): Program {
  const sources = union(
    canonical.sources,
    duplicate.sources,
    (source) => source.url,
  ).map((source) => {
    const other = [...canonical.sources, ...duplicate.sources].find(
      (entry) => entry.url === source.url,
    )
    return {
      ...source,
      title: source.title ?? other?.title ?? null,
      lastVerified:
        source.lastVerified >= (other?.lastVerified ?? source.lastVerified)
          ? source.lastVerified
          : other!.lastVerified,
    }
  })
  return {
    ...canonical,
    sources,
    cycles: mergeCyclesById(canonical.cycles, duplicate.cycles),
    eligibility: {
      ...canonical.eligibility,
      other: union(canonical.eligibility.other, duplicate.eligibility.other, (rule) => rule.toLowerCase()),
    },
    funding: {
      ...canonical.funding,
      type:
        canonical.funding.type !== "unknown"
          ? canonical.funding.type
          : duplicate.funding.type,
      otherBenefits: union(
        canonical.funding.otherBenefits,
        duplicate.funding.otherBenefits,
        (benefit) => benefit.toLowerCase(),
      ),
    },
    guide: {
      steps: union(canonical.guide.steps, duplicate.guide.steps, (item) => item.toLowerCase()),
      documents: union(
        canonical.guide.documents,
        duplicate.guide.documents,
        (item) => item.toLowerCase(),
      ),
      tips: union(canonical.guide.tips, duplicate.guide.tips, (item) => item.toLowerCase()),
      timeline: union(
        canonical.guide.timeline,
        duplicate.guide.timeline,
        (item) => item.toLowerCase(),
      ),
    },
    details: union(
      canonical.details ?? [],
      duplicate.details ?? [],
      (block) => JSON.stringify(block),
    ),
    lastUpdated: UPDATED,
  }
}

function mergeDuplicates(): number {
  let merged = 0
  for (const pair of DUPLICATES) {
    const canonicalFile = path.join(PROGRAMS, `${pair.canonical}.json`)
    const duplicateFile = path.join(PROGRAMS, `${pair.duplicate}.json`)
    if (!existsSync(canonicalFile) || !existsSync(duplicateFile)) continue
    const canonical = read(canonicalFile)
    const duplicate = read(duplicateFile)
    write(mergeProgram(canonical, duplicate))
    unlinkSync(duplicateFile)
    merged += 1
  }
  return merged
}

function cleanAllPrograms(): number {
  let changed = 0
  for (const name of readdirSync(PROGRAMS).filter((entry) => entry.endsWith(".json"))) {
    const file = path.join(PROGRAMS, name)
    const program = read(file)
    const guide = {
      steps: cleanGuideList("steps", program.guide.steps),
      documents: cleanGuideList("documents", program.guide.documents),
      tips: cleanGuideList("tips", program.guide.tips),
      timeline: cleanGuideList("timeline", program.guide.timeline),
    }
    const cycles = cleanCycles(program.cycles, TODAY)
    const next: Program = { ...program, guide, cycles }
    if (JSON.stringify(next) === JSON.stringify(program)) continue
    next.lastUpdated = UPDATED
    write(next)
    changed += 1
  }
  return changed
}

const tuition = repairAllTuition()
repairIba()
repairCgsp()
const removed = removeDuplicateTypeA()
const duplicatesMerged = mergeDuplicates()
const cleaned = cleanAllPrograms()
console.log(
  JSON.stringify({
    tuitionCleared: tuition,
    duplicateRemoved: removed,
    duplicatesMerged,
    cleaned,
  }),
)
