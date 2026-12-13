// Pure presentation helpers for the unverified tier. Kept out of the .astro
// files so the badge and apply framing are unit-testable without a fixture
// program shipping on the live site.
import type { ProgramIndexEntry } from "./filters"

export type BadgeTone = "verified" | "provisional" | "closed" | "unverified"

export interface Badge {
  label: string
  tone: BadgeTone
  icon: "verified-seal" | "clock" | "unverified-seal"
  unverified: boolean
}

/**
 * The cycle badge for a card. Open, Upcoming and Closed are three distinct
 * states; "Active" is gone because it hid whether a student can apply today.
 * An unverified listing is never dressed as an open or upcoming scholarship.
 */
export function cardBadge(entry: ProgramIndexEntry): Badge {
  const isLead = entry.kind === "lead"
  const isUnverified = !isLead && entry.verification === "unverified"
  if (isLead)
    return { label: "Unverified", tone: "unverified", icon: "unverified-seal", unverified: false }
  if (isUnverified)
    return { label: "Unverified", tone: "unverified", icon: "unverified-seal", unverified: true }
  if (entry.cycleStatus === "open") {
    return { label: "Open", tone: "verified", icon: "verified-seal", unverified: false }
  }
  if (entry.cycleStatus === "upcoming") {
    return { label: "Upcoming", tone: "provisional", icon: "clock", unverified: false }
  }
  return { label: "Closed", tone: "closed", icon: "clock", unverified: false }
}

/**
 * The Apply link text. An unverified listing frames the risk in the label, and
 * an upcoming cycle opens the application page without claiming it is live.
 */
export function applyText(label: string, unverified: boolean, upcoming = false): string {
  if (upcoming) {
    return unverified
      ? `Open the ${label} application page (unverified)`
      : `Open the ${label} application page`
  }
  return unverified
    ? `Apply for ${label} at your own risk (unverified)`
    : `Apply for ${label} on the official portal`
}
