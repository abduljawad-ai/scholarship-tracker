// Pure presentation helpers for the unverified tier. Kept out of the .astro
// files so the badge and apply framing are unit-testable without a fixture
// program shipping on the live site.
import type { ProgramIndexEntry } from "./filters"

export type BadgeTone = "verified" | "closed" | "unverified"

export interface Badge {
  label: string
  tone: BadgeTone
  icon: "check-circle" | "clock" | "info"
  unverified: boolean
}

/** The lifecycle badge for a card. An unverified listing is never "verified". */
export function cardBadge(entry: ProgramIndexEntry): Badge {
  const isLead = entry.kind === "lead"
  const isUnverified = !isLead && entry.verification === "unverified"
  if (isLead) return { label: "Not confirmed", tone: "unverified", icon: "info", unverified: false }
  if (isUnverified) return { label: "Unverified", tone: "unverified", icon: "info", unverified: true }
  return entry.lifecycle === "active"
    ? { label: "Active", tone: "verified", icon: "check-circle", unverified: false }
    : { label: "Closed", tone: "closed", icon: "clock", unverified: false }
}

/** The Apply link text. An unverified listing frames the risk in the label. */
export function applyText(label: string, unverified: boolean): string {
  return unverified
    ? `Apply for ${label} at your own risk (unverified)`
    : `Apply for ${label} on the official portal`
}
