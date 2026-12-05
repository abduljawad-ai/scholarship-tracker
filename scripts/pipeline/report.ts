// Run reports: machine-readable JSON for the repository, Markdown for the
// GitHub Actions job summary. Both are derived from the same RunReport.
import { mkdirSync, renameSync, writeFileSync } from "node:fs"
import path from "node:path"
import type { PipelineConfig, RunReport } from "./types"

/** Write `pipeline/runs/<runId>.json` atomically and return its path. */
export function writeReport(config: PipelineConfig, report: RunReport): string {
  mkdirSync(config.reportsDir, { recursive: true })

  const filePath = path.join(config.reportsDir, `${report.runId}.json`)
  const tempPath = `${filePath}.tmp`
  writeFileSync(tempPath, `${JSON.stringify(report, null, 2)}\n`, "utf8")
  renameSync(tempPath, filePath)
  return filePath
}

/** Keep a Markdown table cell on one line and never break the columns. */
function cell(value: string): string {
  return value.replace(/\|/g, "\\|").replace(/\s+/g, " ").trim() || "-"
}

/** Markdown for `$GITHUB_STEP_SUMMARY`; short enough to read in one screen. */
export function renderSummary(report: RunReport): string {
  const lines = [
    `## Scholarship pipeline — ${report.status}`,
    "",
    `- Checked: ${report.checked}`,
    `- Remaining: ${report.remaining}`,
    `- Published: ${report.published.length}`,
    `- Unchanged: ${report.unchanged.length}`,
    `- Failed: ${report.failed.length}`,
    `- Blocked (no page read): ${report.blocked.length}`,
    `- Paused: ${report.paused.length}`,
    `- Review needed: ${report.review.length}`,
    `- Candidates: ${report.candidates}`,
    `- Leads: ${report.leads}`,
    `- Promoted: ${report.promoted}`,
    `- Unhealthy sources: ${report.unhealthy.length}`,
  ]

  if (report.sessions.length > 0) {
    const calls = report.sessions.reduce((total, session) => total + session.calls, 0)
    const max = Math.max(...report.sessions.map((session) => session.calls))
    lines.push(
      `- Provider calls: ${calls} (${(calls / report.sessions.length).toFixed(1)} per session, max ${max})`,
    )
  }

  if (report.discovery) {
    lines.push(
      `- Discovery: ${report.discovery.fetched} fetched, ${report.discovery.accepted} accepted (${report.discovery.stopReason})`,
    )
    if (report.discovery.search) {
      const search = report.discovery.search
      lines.push(
        `- Search: ${search.calls} calls, ${search.fetched} fetched, ${search.candidates} candidates (${search.stopReason})`,
      )
    }
    if (report.discovery.routed && report.discovery.routed.length > 0) {
      const counts = report.discovery.routed.reduce<Record<string, number>>((totals, item) => {
        totals[item.destination] = (totals[item.destination] ?? 0) + 1
        return totals
      }, {})
      lines.push(
        `- Routed: ${Object.entries(counts)
          .map(([destination, count]) => `${count} ${destination}`)
          .join(", ")}`,
      )
    }
  }

  if (report.published.length > 0) {
    lines.push("", "### Published", ...report.published.map((item) => `- ${item}`))
  }
  if (report.failed.length > 0) {
    lines.push(
      "",
      "### Failed",
      ...report.failed.map((item) => `- ${item.item}: ${item.error}`),
    )
  }
  if (report.paused.length > 0) {
    lines.push("", "### Paused", ...report.paused.map((item) => `- ${item}`))
  }
  if (report.review.length > 0) {
    lines.push(
      "",
      "### Review needed",
      ...report.review.map((item) => `- ${item.sourceId}: ${item.url} (${item.reason})`),
    )
  }
  if (report.warnings.length > 0) {
    lines.push("", "### Warnings", ...report.warnings.map((item) => `- ${item}`))
  }

  if (report.sessions.length > 0) {
    lines.push(
      "",
      "### Sessions",
      "| Scholarship | Status | Verification | Turns | Fetches | Searches | Tokens | Keys | Verifier | Commit | Error |",
      "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |",
      ...report.sessions.map((session) => {
        const verifier = session.verifier
          ? `${session.verifier.provider}/${session.verifier.keyLabel ?? "?"}`
          : "-"
        const commit = session.commit
          ? session.commit.sha?.slice(0, 7) ?? session.commit.error ?? "none"
          : "-"
        return `| ${[
          cell(session.programId ?? session.seedId),
          session.status,
          session.verification ?? "-",
          String(session.turns),
          String(session.fetches),
          String(session.searches),
          String(session.inputTokens + session.outputTokens),
          cell(session.keys.join(", ")),
          cell(verifier),
          cell(commit),
          cell(session.error ?? ""),
        ].join(" | ")} |`
      }),
    )
  }
  if (report.unhealthy.length > 0) {
    lines.push(
      "",
      "### Unhealthy sources",
      ...report.unhealthy.map((item) => `- ${item}`),
    )
  }
  if (report.discovery && report.discovery.errors.length > 0) {
    lines.push(
      "",
      "### Discovery errors",
      ...report.discovery.errors.map((item) => `- ${item}`),
    )
  }

  const providerEntries = Object.entries(report.providers)
  if (providerEntries.length > 0) {
    lines.push("", "### AI Providers")
    for (const [id, stats] of providerEntries) {
      let line = `- ${id}: ${stats.calls} calls, ${stats.errors} errors`
      if (stats.keys && Object.keys(stats.keys).length > 0) {
        const keyParts = Object.entries(stats.keys).map(
          ([lbl, k]) => `${lbl}: ${k.calls}${k.cooling ? " (cooling)" : ""}`,
        )
        line += ` [${keyParts.join(", ")}]`
      }
      lines.push(line)
    }
  }

  return `${lines.join("\n")}\n`
}
