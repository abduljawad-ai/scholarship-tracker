// CLI-facing wrapper around the parallel orchestrator. All pipeline behaviour
// lives in `orchestrator.ts`; this file runs it, writes the report, and flips
// the site to live after a clean live run.
import type { OrchestratorOptions, OrchestratorResult } from "./orchestrator"
import { runPipeline as runOrchestrator } from "./orchestrator"
import { createCommitQueue } from "./commit"
import { discoverNewSources, discoveryReportOf, markPublishedCandidates } from "./discover-stage"
import { setRunStatusLive } from "./publish"
import { writeReport } from "./report"
import { createFileStore } from "./state"

export type RunOptions = OrchestratorOptions
export type RunResult = OrchestratorResult

export async function runPipeline(options: RunOptions): Promise<RunResult> {
  const store = options.store ?? createFileStore(options.config.statePath)
  const runOptions: RunOptions = { ...options, store }

  // Discovery only queues candidates, but it does spend provider calls. Dry
  // runs and maintenance runs skip it; a live run with discovery enabled
  // searches first so a page found tonight can be researched in the same run.
  const discovery =
    options.discovery && options.allowLive && !options.dryRun
      ? await discoverNewSources({
          config: options.config,
          router: options.router,
          store,
          now: options.now,
          fetchImpl: options.fetchImpl,
          sleep: options.sleep,
          forceSearch: options.forceSearch,
        })
      : null

  const result = await runOrchestrator(runOptions)

  if (discovery !== null) {
    const promoted = markPublishedCandidates(options.config, options.now)
    result.report.candidates =
      (discovery.surface?.accepted.length ?? 0) + (discovery.search?.candidates.length ?? 0)
    result.report.promoted = promoted
    result.report.discovery = discoveryReportOf(discovery)
    result.report.warnings.push(...discovery.errors)
  }

  if (!options.dryRun) writeReport(options.config, result.report)

  // A run that published at least one program did real work. Deterministic
  // per-seed failures (an unreachable provider page, a model that returns an
  // empty draft) must not keep the freshness date frozen.
  const didWork = result.summary.published.length > 0
  const live = options.allowLive && !options.dryRun && didWork
  if (live) setRunStatusLive(options.config.runStatusPath, options.now)

  // The orchestrator's queue only commits published programs. Commit the final
  // pruned state on every run (so a paused run can resume), and add the
  // freshness file when the run went live. Without this, the Actions workspace
  // throws both away and the banner stays frozen on the previous date.
  if (!options.dryRun && options.commit) {
    const queue = createCommitQueue({
      cwd: process.cwd(),
      branch: "main",
      push: options.push,
      dryRun: false,
    })
    const commit = await queue.commitRunStatus({
      runId: result.summary.runId,
      statePath: options.config.statePath,
      runStatusPath: live ? options.config.runStatusPath : undefined,
      ...(discovery !== null ? { extraPaths: [options.config.candidatesPath] } : {}),
    })
    if (commit.error !== null) {
      result.report.warnings.push(`run status commit failed: ${commit.error}`)
    }
  }

  return result
}
