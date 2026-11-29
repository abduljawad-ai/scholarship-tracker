import type { Cycle } from "./schema"

/**
 * Apply is shown only for a live cycle whose apply URL was verified. A closed
 * cycle, a provisional apply link, or a missing URL never gets the button.
 */
export function canApply(cycle: Cycle): boolean {
  return (
    (cycle.status === "open" || cycle.status === "upcoming") &&
    cycle.verification.applyUrl === "verified" &&
    cycle.apply.url !== null
  )
}

/**
 * Why Apply is not shown. The page states the reason instead of rendering a
 * dead button, so the reader is never left guessing.
 */
export function applyReason(cycle: Cycle): string {
  if (cycle.status === "closed" || cycle.status === "archived") {
    return "Applications are closed for this cycle."
  }
  if (cycle.verification.applyUrl !== "verified") {
    return "Apply link not verified — check official page."
  }
  if (cycle.apply.url === null) {
    return "No application link listed — check official page."
  }
  return ""
}
