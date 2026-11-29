// Leads are pointers, not facts. They live in their own directory so an
// unconfirmed item can never be loaded by the program listing, archive,
// tracker, or site search. Writes are atomic; a crashed run leaves no partial
// lead behind.
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from "node:fs"
import path from "node:path"
import { LeadSchema, type Lead } from "../../src/lib/schema"

export function loadLeadsFrom(dir: string): Lead[] {
  if (!existsSync(dir)) return []
  const leads: Lead[] = []
  for (const filename of readdirSync(dir).filter((name) => name.endsWith(".json")).sort()) {
    const raw = JSON.parse(readFileSync(path.join(dir, filename), "utf8")) as unknown
    leads.push(LeadSchema.parse(raw))
  }
  return leads
}

export function writeLeadFile(lead: Lead, dir: string): void {
  const parsed = LeadSchema.parse(lead)
  mkdirSync(dir, { recursive: true })
  const filePath = path.join(dir, `${parsed.leadId}.json`)
  const tempPath = `${filePath}.tmp`
  writeFileSync(tempPath, `${JSON.stringify(parsed, null, 2)}\n`, "utf8")
  renameSync(tempPath, filePath)
}

export function leadIdFor(
  title: string,
  provider: string,
  existing: Iterable<string>,
): string {
  const base =
    `${title}-${provider}`
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 70) || "lead"
  const used = new Set(existing)
  let id = base
  let suffix = 2
  while (used.has(id)) {
    id = `${base}-${suffix}`
    suffix += 1
  }
  return id
}

/** Insert or replace one lead by id, preserving the rest of the audit trail. */
export function upsertLead(existing: Lead[], incoming: Lead): Lead[] {
  const index = existing.findIndex((lead) => lead.leadId === incoming.leadId)
  if (index < 0) return [...existing, incoming]
  const next = [...existing]
  next[index] = incoming
  return next
}

/**
 * Mark a lead as promoted once the same page has been published as a program.
 * The record stays on disk for audit but disappears from the public shelf, so
 * a confirmed scholarship is never listed twice.
 */
export function promoteLead(lead: Lead, programId: string, today: string): Lead {
  return {
    ...lead,
    status: "promoted",
    promotedTo: programId,
    rejectionReason: null,
    lastChecked: today,
  }
}
