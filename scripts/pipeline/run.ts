// CLI-facing wrapper around the parallel orchestrator. All pipeline behaviour
// lives in `orchestrator.ts`; this file only runs it, writes the report, and
// flips the site to live after a clean live run.
import type { OrchestratorOptions, OrchestratorResult } from "./orchestrator"
import { runPipeline as runOrchestrator } from "./orchestrator"
import { setRunStatusLive } from "./publish"
import { writeReport } from "./report"

export type RunOptions = OrchestratorOptions
export type RunResult = OrchestratorResult

export async function runPipeline(options: RunOptions): Promise<RunResult> {
  const result = await runOrchestrator(options)

  if (!options.dryRun) writeReport(options.config, result.report)

  const clean =
    result.summary.status === "complete" &&
    result.summary.failed.length === 0 &&
    result.summary.published.length > 0
  if (options.allowLive && !options.dryRun && clean) {
    setRunStatusLive(options.config.runStatusPath, options.now)
  }

  return result
}
