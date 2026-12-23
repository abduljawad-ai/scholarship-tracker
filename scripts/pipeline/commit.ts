// Per-scholarship commit queue. Every operation chains on one promise so two
// sessions never race git. A failed commit returns an error instead of
// throwing; the orchestrator reports it. Nothing runs git in a dry run.
import { execFileSync } from "node:child_process"

export interface CommitResult {
  sha: string | null
  error: string | null
}

export interface CommitRunner {
  run(args: string[], cwd: string): string
}

export interface CommitQueue {
  commitScholarship(input: {
    programId: string
    title: string
    researchPath: string
    statePath?: string
  }): Promise<CommitResult>
  /**
   * Record the end of a run: the freshness file (when the run went live) and
   * the pruned resume state. The report is a CI artifact, not a commit.
   */
  commitRunStatus(input: {
    runId: string
    statePath?: string
    runStatusPath?: string
    /** Machine-owned queues that changed this run (e.g. discovery candidates). */
    extraPaths?: string[]
  }): Promise<CommitResult>
  /** Force-push any commits not yet pushed (call at run end, on any outcome). */
  flush(): Promise<CommitResult>
}

export interface CommitQueueOptions {
  cwd: string
  branch: string
  push: boolean
  dryRun: boolean
  /** Push every N commits (and always on commitRunStatus). Default 10. 1 = old per-commit push. */
  pushEvery?: number
  runner?: CommitRunner
  sleep?: (ms: number) => Promise<void>
}

const PUSH_ATTEMPTS = 3
const PUSH_BACKOFF_MS = [1_000, 2_000, 4_000]

function defaultRunner(): CommitRunner {
  return {
    run(args, cwd) {
      return execFileSync("git", args, { cwd, encoding: "utf8" }).trim()
    },
  }
}

export function createCommitQueue(options: CommitQueueOptions): CommitQueue {
  const { cwd, branch, push, dryRun } = options
  const pushEvery = Math.max(1, options.pushEvery ?? 10)
  const runner = options.runner ?? defaultRunner()
  const sleep =
    options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)))

  // One chain: every commit waits for the previous one to finish.
  let chain: Promise<unknown> = Promise.resolve()
  // Commits since the last push. Batching avoids one Cloudflare build per
  // scholarship (which cancels/supersedes builds and leaves the site mixed).
  let pending = 0

  function run(args: string[]): string {
    return runner.run(args, cwd)
  }

  async function commit(
    message: string,
    paths: string[],
    pushBranch: string | null,
    forcePush: boolean,
  ): Promise<CommitResult> {
    if (dryRun) return { sha: null, error: null }

    try {
      run(["add", "--", ...paths])
      // No skip directive: Cloudflare Pages skips the build for subjects that
      // contain [CF-Pages-Skip] (or the other CI-skip prefixes), and every
      // push to main is what publishes the day's data.
      run(["commit", "-m", message])
      const sha = run(["rev-parse", "HEAD"]) || null
      pending += 1

      // Push in batches: every `pushEvery` commits, or when forced (run end).
      // The final commitRunStatus always forces, so nothing is left unpushed.
      const due = forcePush || pending >= pushEvery
      if (push && pushBranch && due) {
        pending = 0
        for (let attempt = 0; attempt < PUSH_ATTEMPTS; attempt += 1) {
          try {
            run(["pull", "--rebase", "--autostash", "origin", pushBranch])
            run(["push", "origin", `HEAD:${pushBranch}`])
            break
          } catch (err) {
            if (attempt === PUSH_ATTEMPTS - 1) {
              return {
                sha,
                error: `push failed: ${err instanceof Error ? err.message : String(err)}`,
              }
            }
            await sleep(PUSH_BACKOFF_MS[attempt]!)
          }
        }
      }

      return { sha, error: null }
    } catch (err) {
      return {
        sha: null,
        error: err instanceof Error ? err.message : String(err),
      }
    }
  }

  function enqueue(operation: () => Promise<CommitResult>): Promise<CommitResult> {
    const next = chain.then(operation, operation)
    // Keep the chain alive even when this operation fails.
    chain = next.catch(() => undefined)
    return next
  }

  return {
    commitScholarship(input) {
      return enqueue(() =>
        commit(
          `data(${input.programId}): refresh ${input.title}`,
          [
            `src/data/programs/${input.programId}.json`,
            input.researchPath,
            ...(input.statePath ? [input.statePath] : []),
          ],
          branch,
          false,
        ),
      )
    },

    commitRunStatus(input) {
      const paths = [input.statePath, input.runStatusPath, ...(input.extraPaths ?? [])].filter(
        (entry): entry is string => typeof entry === "string" && entry.length > 0,
      )
      if (paths.length === 0) return Promise.resolve({ sha: null, error: null })
      return enqueue(() => commit(`data: record run ${input.runId}`, paths, branch, true))
    },

    flush() {
      return enqueue(async () => {
        if (!push || !branch || pending === 0) return { sha: null, error: null }
        pending = 0
        for (let attempt = 0; attempt < PUSH_ATTEMPTS; attempt += 1) {
          try {
            run(["pull", "--rebase", "--autostash", "origin", branch])
            run(["push", "origin", `HEAD:${branch}`])
            return { sha: run(["rev-parse", "HEAD"]) || null, error: null }
          } catch (err) {
            if (attempt === PUSH_ATTEMPTS - 1) {
              return {
                sha: null,
                error: `flush push failed: ${err instanceof Error ? err.message : String(err)}`,
              }
            }
            await sleep(PUSH_BACKOFF_MS[attempt]!)
          }
        }
        return { sha: null, error: null }
      })
    },
  }
}