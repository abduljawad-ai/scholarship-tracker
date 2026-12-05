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

  // A run that published at least one program did real work. Deterministic
  // per-seed failures (an unreachable provider page, a model that returns an
  // empty draft) must not keep the freshness date frozen.
  const didWork = result.summary.published.length > 0
  if (options.allowLive && !options.dryRun && didWork) {
    setRunStatusLive(options.config.runStatusPath, options.now)
  }

  return result
}
