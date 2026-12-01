// CLI entry point for the daily pipeline. Kept separate from run.ts so tests
// can import the argument parser without starting a run.
import { appendFileSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { parseArgs as nodeParseArgs } from "node:util"
import { loadConfig } from "./config"
import type { SeedScope } from "./orchestrator"
import { renderSummary } from "./report"
import { createRouter } from "./router"
import { RateLimitScheduler } from "./scheduler"
import { runPipeline } from "./run"
import { createFileStore, createMemoryStore } from "./state"

export interface CliOptions {
  maxItems: number
  sourceId?: string
  dryRun: boolean
  live: boolean
  discovery: boolean
  forceSearch: boolean
  forceResearch: boolean
  seedScope: SeedScope
  maxSeeds: number
  commit: boolean
  push: boolean
  concurrency: number
  runBudgetMs: number
}

function positiveInt(raw: string | undefined, name: string, fallback: number): number {
  if (raw === undefined) return fallback
  const value = Number(raw)
  if (!Number.isInteger(value) || value < 1) {
    throw new Error(`${name} must be a positive integer`)
  }
  return value
}

function readSeedScope(raw: string | undefined): SeedScope {
  const value = raw ?? "all"
  if (value !== "known" && value !== "backlog" && value !== "all") {
    throw new Error(`--seed-scope must be known, backlog, or all (got "${value}")`)
  }
  return value
}

/** Flags win over CI environment defaults; both must be valid. */
export function parseArgs(
  argv: string[],
  env: Record<string, string | undefined> = {},
): CliOptions {
  const { values } = nodeParseArgs({
    args: argv,
    options: {
      "max-items": { type: "string" },
      "max-seeds": { type: "string" },
      source: { type: "string" },
      "dry-run": { type: "boolean" },
      live: { type: "boolean" },
      "no-discovery": { type: "boolean" },
      "force-search": { type: "boolean" },
      "force-research": { type: "boolean" },
      "seed-scope": { type: "string" },
      "no-commit": { type: "boolean" },
      push: { type: "boolean" },
      concurrency: { type: "string" },
      "run-budget-ms": { type: "string" },
    },
    strict: true,
    allowPositionals: false,
  })

  const dryRun = values["dry-run"] ?? false
  const maxItems = positiveInt(values["max-items"], "--max-items", 20)
  const maxSeeds = positiveInt(
    values["max-seeds"],
    "--max-seeds",
    positiveInt(env.PIPELINE_MAX_SEEDS, "PIPELINE_MAX_SEEDS", maxItems),
  )

  return {
    maxItems,
    sourceId: values.source,
    dryRun,
    live: values.live ?? false,
    discovery: !(values["no-discovery"] ?? false),
    forceSearch: values["force-search"] ?? false,
    forceResearch: values["force-research"] ?? false,
    seedScope: readSeedScope(values["seed-scope"] ?? env.PIPELINE_SEED_SCOPE),
    maxSeeds,
    // A dry run never commits, even when commit was not explicitly disabled.
    commit: !dryRun && !(values["no-commit"] ?? false),
    push: (values.push ?? false) || env.PIPELINE_PUSH === "1",
    concurrency: positiveInt(
      values.concurrency,
      "--concurrency",
      positiveInt(env.PIPELINE_CONCURRENCY, "PIPELINE_CONCURRENCY", 2),
    ),
    runBudgetMs: positiveInt(
      values["run-budget-ms"],
      "--run-budget-ms",
      positiveInt(env.PIPELINE_RUN_BUDGET_MS, "PIPELINE_RUN_BUDGET_MS", 2_100_000),
    ),
  }
}

export async function main(
  argv: string[] = process.argv.slice(2),
  env: Record<string, string | undefined> = process.env,
): Promise<number> {
  const options = parseArgs(argv, env)
  const config = loadConfig(env)

  if (Object.keys(config.providers).length === 0) {
    console.log("No AI providers configured — pipeline skipped.")
    return 0
  }

  console.log(
    `Pipeline: profile=${config.profile} scope=${options.seedScope} seeds=${options.maxSeeds} ` +
      `concurrency=${options.concurrency} budget=${options.runBudgetMs}ms ` +
      `dryRun=${options.dryRun} commit=${options.commit} push=${options.push}`,
  )

  const baseStore = createFileStore(config.statePath)
  const store = options.dryRun ? createMemoryStore(baseStore.get()) : baseStore
  const scheduler = new RateLimitScheduler({ config, store })
  const router = createRouter({ config, store, scheduler })

  const result = await runPipeline({
    config,
    router,
    scheduler,
    store,
    fetchImpl: fetch,
    now: new Date(),
    dryRun: options.dryRun,
    maxItems: options.maxItems,
    sourceId: options.sourceId,
    allowLive: options.live,
    discovery: options.discovery,
    forceSearch: options.forceSearch,
    forceResearch: options.forceResearch,
    seedScope: options.seedScope,
    maxSeeds: options.maxSeeds,
    commit: options.commit,
    push: options.push,
    concurrency: options.concurrency,
    runBudgetMs: options.runBudgetMs,
  })

  const summary = renderSummary(result.report)
  console.log(summary)

  if (env.GITHUB_STEP_SUMMARY) {
    appendFileSync(env.GITHUB_STEP_SUMMARY, summary)
  }

  return result.summary.status === "failed" ? 1 : 0
}

const invokedDirectly =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href

if (invokedDirectly) {
  main()
    .then((code) => {
      process.exitCode = code
    })
    .catch((err) => {
      console.error(err instanceof Error ? err.message : err)
      process.exitCode = 1
    })
}
