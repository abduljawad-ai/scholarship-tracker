// Build-time only: leads are pointers to a page the robot found elsewhere.
// They are deliberately loaded from a separate directory so an unconfirmed
// item can never leak into the program listing, archive, search, or tracker.
import { existsSync, readdirSync, readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { parseLead, type Lead } from "./schema"

const SOURCE_LEADS_DIR = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "../data/leads",
)
const ROOT_LEADS_DIR = path.resolve(process.cwd(), "src/data/leads")
const LEADS_DIR = existsSync(ROOT_LEADS_DIR) ? ROOT_LEADS_DIR : SOURCE_LEADS_DIR

const BAND_LABELS: Record<Lead["trust"]["band"], string> = {
  verified: "Verified",
  provisional: "Provisional",
  "third-party": "Reported elsewhere",
  unverified: "Unconfirmed",
}

export function trustBandLabel(band: Lead["trust"]["band"]): string {
  return BAND_LABELS[band]
}

export function loadLeadsFrom(dir: string): Lead[] {
  if (!existsSync(dir)) return []
  const leads: Lead[] = []
  for (const filename of readdirSync(dir).filter((name) => name.endsWith(".json")).sort()) {
    const raw = JSON.parse(readFileSync(path.join(dir, filename), "utf8")) as unknown
    leads.push(parseLead(raw))
  }
  return leads
}

/** Visible leads, newest first. Promoted and rejected entries stay on disk for audit. */
export function visibleLeads(leads: Lead[]): Lead[] {
  return leads
    .filter((lead) => lead.status === "lead")
    .sort((a, b) => b.firstSeenAt.localeCompare(a.firstSeenAt))
}

/** The public shelf: only leads that are still unconfirmed. */
export function loadLeads(): Lead[] {
  return visibleLeads(loadLeadsFrom(LEADS_DIR))
}
